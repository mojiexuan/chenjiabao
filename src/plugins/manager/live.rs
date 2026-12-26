use super::{Command, Config, Panel, Policy, stale};
use crate::{
    AppState, Error, Result, http_app,
    kernel::{Event, Kernel, Lifecycle},
    plugins::{
        business::Fleet,
        monitor::{Recovery, Row, Status},
        options::Options,
        packages,
    },
    state::Shared,
};
use arc_swap::ArcSwap;
use axum::{Router, extract::Request, response::Response};
use sqlx::PgConnection;
use std::{
    convert::Infallible,
    sync::{Arc, Weak},
    task::{Context, Poll},
    time::Duration,
};
use tokio::sync::Mutex;
use tower_service::Service;

struct Snapshot {
    config: Config,
    state: AppState,
    router: Router,
}

pub(crate) struct Manager {
    recovery: std::sync::Mutex<Recovery>,
    policy: Policy,
    writer: Mutex<()>,
    current: ArcSwap<Snapshot>,
}

// Pick the generation per request, including on already-open connections.
// Router::call constructs the owned future before the guard is released.
#[derive(Clone)]
pub(crate) struct Live(Arc<Manager>);

impl Service<Request> for Live {
    type Response = Response;
    type Error = Infallible;
    type Future = <Router as Service<Request>>::Future;

    fn poll_ready(&mut self, _: &mut Context<'_>) -> Poll<std::result::Result<(), Self::Error>> {
        Poll::Ready(Ok(()))
    }

    fn call(&mut self, request: Request) -> Self::Future {
        self.0.current.load().router.clone().call(request)
    }
}

async fn load(db: &mut PgConnection) -> Result<Config> {
    // One MVCC snapshot. Never combine a registry revision with binaries
    // committed by a different transaction.
    let (value, bundles): (Option<String>, Option<String>) = sqlx::query_as(
        "SELECT (SELECT value FROM site_settings WHERE key='pluginCenter'),
                               (SELECT value FROM site_settings WHERE key='pluginPackages')",
    )
    .fetch_one(&mut *db)
    .await?;
    let mut config: Config = match value {
        Some(json) => match serde_json::from_str(&json) {
            Ok(config) => config,
            Err(_) => return Ok(restricted()),
        },
        None if bundles.is_none() => Config::default(),
        None => return Ok(restricted()),
    };
    // Invalid persisted options isolate the corresponding optional module.
    // Never let stored data disable the core or override an environment lock.
    let policy = Policy::environment();
    config.disabled.retain(|id| {
        super::PLUGINS
            .iter()
            .any(|p| p.id == id && p.optional && p.id != policy.provider)
    });
    config.values.retain(|id, value| {
        if super::options::validate(id, value).is_ok() {
            return true;
        }
        if super::PLUGINS
            .iter()
            .any(|p| p.id == id && p.optional && p.id != policy.provider)
        {
            tracing::error!(plugin=%id,"原生插件配置异常，已停用");
            config.disabled.insert(id.clone());
        }
        false
    });
    if let Some(data) = bundles {
        match packages::decode_bundles(&data) {
            Ok((bundles, read_only)) => {
                config.bundles = bundles;
                config.storage_error = read_only;
            }
            Err(_) => {
                tracing::error!("第三方插件存储损坏，已暂停加载并保护原始数据");
                config.storage_error = true;
            }
        }
    }
    packages::restore_faults(db, &mut config.bundles).await?;
    Ok(config)
}

fn restricted() -> Config {
    tracing::error!("插件控制记录损坏，已暂停可选插件及管理写入");
    let policy = Policy::environment();
    let disabled = super::PLUGINS
        .iter()
        .filter(|p| p.optional && p.id != policy.provider)
        .map(|p| p.id.to_owned())
        .collect();
    Config {
        disabled,
        invalid_center: true,
        storage_error: true,
        ..Default::default()
    }
}

/// Read the effective configuration without starting lifecycle hooks or binding
/// a port. The existing --list-plugins command remains usable offline.
pub(crate) async fn configured(db: &sqlx::PgPool) -> Result<(Kernel, packages::Library)> {
    let config = load(&mut *db.acquire().await?).await?;
    Options::parse(&config.values)?;
    let kernel = Policy::environment()
        .kernel(&config)
        .map_err(Error::bad_request)?;
    let mut library =
        packages::Library::restore(config.revision, &kernel.active, &config.bundles, None, None)?;
    library.storage_error = config.storage_error;
    Ok((kernel, library))
}

struct Candidate {
    business: Fleet,
    config: Config,
    kernel: Kernel,
    options: Options,
    lifecycle: Lifecycle,
    packages: Arc<packages::Library>,
}

impl Candidate {
    fn prepare(
        policy: &Policy,
        mut config: Config,
        previous: Option<&Snapshot>,
        restore: bool,
    ) -> Result<Self> {
        let (mut kernel, initial) = if previous.is_none() {
            let (kernel, lifecycle) = policy.restore(&mut config)?;
            (kernel, Some(lifecycle))
        } else {
            (policy.kernel(&config).map_err(Error::bad_request)?, None)
        };
        let options = Options::parse(&config.values)?;
        // A replica may skip revisions. If the journal no longer covers that
        // interval, safely recreate all instances instead of guessing.
        let from = previous.map_or(0, |s| s.config.revision);
        let events = config.history.iter().take_while(|e| e.revision > from);
        let mut changed: std::collections::HashSet<_> =
            events.clone().map(|e| e.id.as_str()).collect();
        let retry = config.retry.take();
        if let Some(id) = retry.as_deref() {
            changed.insert(id);
        }
        let reusable =
            previous.filter(|_| from.checked_add(events.count() as u64) == Some(config.revision));
        let business = Fleet::prepare(
            kernel.extensions.modules,
            reusable.map(|s| &s.state.business),
            &changed,
            restore,
        )?;
        // A local crash must not edit the desired state in PostgreSQL. Exclude
        // failed modules from this instance's routes, caches and dependency graph.
        if !business.quarantined().is_empty() {
            let mut effective = config.clone();
            effective
                .disabled
                .extend(business.quarantined().iter().map(|m| m.id().to_owned()));
            kernel = policy.kernel(&effective).map_err(Error::bad_request)?;
        }
        let assemble = if restore {
            packages::Library::restore
        } else {
            packages::Library::build
        };
        let mut packages = assemble(
            config.revision,
            &kernel.active,
            &config.bundles,
            reusable.map(|s| s.state.packages.as_ref()),
            Some(&changed),
        )?;
        packages.storage_error = config.storage_error;
        let lifecycle = if let Some(initial) = initial {
            initial
        } else {
            Lifecycle::prepare(
                &kernel.active,
                &config.values,
                reusable.map(|s| &s.state.lifecycle),
                changed,
            )
            .map_err(|reason| {
                tracing::error!(%reason, "无法启动插件，已放弃此次装配");
                Error::internal()
            })?
        };
        Ok(Self {
            business,
            config,
            kernel,
            options,
            lifecycle,
            packages: Arc::new(packages),
        })
    }

    fn mount(
        self,
        shared: Arc<Shared>,
        manager: Weak<Manager>,
        previous: Option<&AppState>,
    ) -> Snapshot {
        let state = AppState::mount(
            shared,
            manager,
            self.kernel.extensions,
            self.options,
            self.lifecycle,
            self.packages,
            previous,
        )
        .with_business(self.business);
        let router = http_app(state.clone(), self.kernel.routes);
        Snapshot {
            config: self.config,
            state,
            router,
        }
    }
}

impl Live {
    pub async fn start(shared: Arc<Shared>) -> Result<Self> {
        let policy = Policy::environment();
        let config = load(&mut *shared.db.acquire().await?).await?;
        let manager = Manager::new(shared, policy, config)?;
        let supervisor = Arc::downgrade(&manager);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_millis(250)).await;
                let Some(manager) = supervisor.upgrade() else {
                    break;
                };
                if let Err(error) = manager.recover().await {
                    tracing::warn!(%error,"插件自动恢复失败，保留隔离");
                }
            }
        });
        packages::dispatch(Arc::downgrade(&manager));
        packages::start_tasks(Arc::downgrade(&manager));
        // Also detect an idle exit when every affected page is already cached.
        let watch = Arc::downgrade(&manager);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_millis(40)).await;
                let Some(manager) = watch.upgrade() else {
                    break;
                };
                if !manager.current.load().state.business.failed() {
                    continue;
                }
                let _guard = manager.writer.lock().await;
                let old = manager.current.load_full();
                if old.state.business.failed() {
                    match manager.prepare(old.config.clone(), &old, true).await {
                        Ok(next) => manager.publish(next),
                        Err(error) => {
                            tracing::error!(%error, "无法重新装配已隔离的业务插件");
                            tokio::time::sleep(Duration::from_secs(1)).await;
                        }
                    }
                }
            }
        });
        // A dormant process holds no dedicated LISTEN connection. Synchronize
        // replicas off the serving path, without retaining the server on exit.
        let weak = Arc::downgrade(&manager);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(5)).await;
                let Some(manager) = weak.upgrade() else { break };
                if let Err(error) = manager.sync().await {
                    tracing::warn!(%error, "插件同步失败，保留上一版");
                }
            }
        });
        Ok(Self(manager))
    }
}

impl Snapshot {
    fn status(&self) -> Vec<Status> {
        let mut out = Vec::new();
        self.state.business.observe(&mut out);
        self.state.packages.observe(&mut out);
        out
    }
}
impl Manager {
    fn recovery(&self) -> std::sync::MutexGuard<'_, Recovery> {
        self.recovery.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub(crate) fn metrics(&self) -> Vec<Row> {
        let mut monitor = self.recovery();
        monitor.rows(self.current.load().status())
    }
    async fn recover(self: &Arc<Self>) -> Result<()> {
        let Ok(guard) = self.writer.try_lock() else {
            return Ok(());
        };
        let old = self.current.load_full();
        if old.state.business.failed() {
            return Ok(());
        }
        let next = self.recovery().next(&old.status());
        let Some((id, native)) = next else {
            return Ok(());
        };
        tracing::info!(plugin=%id,"尝试恢复插件进程");
        if native {
            let mut config = old.config.clone();
            config.retry = Some(id);
            self.publish(self.prepare(config, &old, true).await?);
            Ok(())
        } else {
            // The regular transaction checks the revision again after taking
            // the writer lock and PostgreSQL advisory lock, also across hosts.
            drop(guard);
            change_package(
                &old.state,
                packages::Command::retry(id, old.config.revision),
                0,
            )
            .await
        }
    }

    pub(crate) fn current_state(&self) -> AppState {
        self.current.load().state.clone()
    }

    fn new(shared: Arc<Shared>, policy: Policy, config: Config) -> Result<Arc<Self>> {
        let initial = Candidate::prepare(&policy, config, None, true)?;
        initial.packages.watch_workers(&shared.db);
        tracing::info!(
            plugins = initial.kernel.active.len(),
            search = initial.kernel.search_provider,
            revision = initial.config.revision,
            "插件装配完成"
        );
        Ok(Arc::new_cyclic(|weak| Manager {
            policy,
            writer: Mutex::new(()),
            recovery: Default::default(),
            current: ArcSwap::from_pointee(initial.mount(shared, weak.clone(), None)),
        }))
    }

    pub(crate) fn invalidate_newer_view(&self, source: &AppState, event: Event<'_>) {
        let current = self.current.load();
        if !Arc::ptr_eq(&current.state.config, &source.config) {
            crate::plugins::invalidate_view(&current.state, event);
        }
    }

    fn stage(&self, config: Config, old: &Snapshot, restore: bool) -> Result<Arc<Snapshot>> {
        let next = Candidate::prepare(&self.policy, config, Some(old), restore)?;
        Ok(Arc::new(next.mount(
            old.state.shared.clone(),
            old.state.manager.clone(),
            Some(&old.state),
        )))
    }

    async fn prepare(
        self: &Arc<Self>,
        config: Config,
        old: &Arc<Snapshot>,
        restore: bool,
    ) -> Result<Arc<Snapshot>> {
        let permit = if config.bundles.is_empty() {
            None
        } else {
            Some(
                old.state
                    .wasm_cpu
                    .clone()
                    .acquire_owned()
                    .await
                    .map_err(|_| Error::internal())?,
            )
        };
        let old = old.clone();
        let manager = self.clone();
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            manager.stage(config, &old, restore)
        })
        .await
        .map_err(|_| Error::internal())?
    }

    fn publish(&self, next: Arc<Snapshot>) {
        let revision = next.config.revision;
        next.state.packages.watch_workers(&next.state.db);
        let mut recovery = self.recovery();
        let old = self.current.load();
        let manual = next
            .config
            .history
            .first()
            .filter(|e| e.revision > old.config.revision && e.actor != 0)
            .map(|e| e.id.as_str());
        recovery.update(&old.status(), None);
        recovery.update(&next.status(), manual);
        self.current.store(next);
        tracing::info!(revision, "插件变更已生效");
    }

    async fn sync(self: &Arc<Self>) -> Result<()> {
        let Ok(_guard) = self.writer.try_lock() else {
            return Ok(());
        };
        let old = self.current.load_full();
        let mut db = old.state.db.acquire().await?;
        // Poll only the small control row, never the package payloads.
        let revision: Option<String> = sqlx::query_scalar(
            "SELECT value::json->>'revision' FROM site_settings WHERE key='pluginCenter'",
        )
        .fetch_optional(&mut *db)
        .await?;
        if !revision.is_some_and(|s| s.parse::<u64>().is_ok_and(|r| r > old.config.revision)) {
            old.state.packages.sync_faults(&mut db).await?;
            return Ok(());
        }
        let config = load(&mut db).await?;
        drop(db);
        if config.revision > old.config.revision {
            self.publish(self.prepare(config, &old, true).await?);
        }
        Ok(())
    }
}

pub(crate) async fn panel(state: &AppState) -> Result<Panel> {
    let manager = state.manager.upgrade().ok_or_else(Error::internal)?;
    let snapshot = manager.current.load();
    let mut panel = snapshot
        .config
        .panel(&manager.policy, &snapshot.state.packages);
    for entry in &mut panel.entries {
        entry.quarantined = snapshot
            .state
            .business
            .quarantined()
            .iter()
            .any(|m| m.id() == entry.plugin.id);
    }
    Ok(panel)
}

pub(crate) fn package_panel(state: &AppState) -> Result<packages::Panel> {
    let manager = state.manager.upgrade().ok_or_else(Error::internal)?;
    let snapshot = manager.current.load();
    Ok(snapshot.state.packages.panel(&snapshot.config.history))
}

pub(crate) async fn change_package(
    state: &AppState,
    command: packages::Command,
    actor: i64,
) -> Result<()> {
    commit(state, command.revision, true, move |config, _, library| {
        let id = command.id.clone();
        let action = command.action.clone();
        command.apply(library, &mut config.bundles)?;
        config.record(id, action, actor)
    })
    .await
}

pub(crate) async fn change(state: &AppState, command: Command, actor: i64) -> Result<()> {
    commit(state, command.revision, false, move |config, policy, _| {
        config.update(policy, command, actor)
    })
    .await
}

async fn commit(
    state: &AppState,
    revision: u64,
    write_bundles: bool,
    edit: impl FnOnce(&mut Config, &Policy, &packages::Library) -> Result<()>,
) -> Result<()> {
    let manager = state.manager.upgrade().ok_or_else(Error::internal)?;
    let _guard = manager.writer.lock().await;
    let old = manager.current.load_full();
    if revision != old.config.revision {
        return Err(stale());
    }
    let mut tx = state.db.begin().await?;
    // Serialize even the very first write when there is no row to lock.
    sqlx::query("SELECT pg_advisory_xact_lock(682146715)")
        .execute(&mut *tx)
        .await?;
    let mut config = load(&mut tx).await?;
    if config.invalid_center || (write_bundles && config.storage_error) {
        return Err(Error::bad_request("插件存储异常，请先恢复配置"));
    }
    if config.revision != revision {
        tx.rollback().await?;
        if config.revision > old.config.revision {
            manager.publish(manager.prepare(config, &old, true).await?);
        }
        return Err(stale());
    }
    if !old.config.invalid_center {
        config.disabled.extend(old.config.disabled.iter().cloned());
    }
    edit(&mut config, &manager.policy, &old.state.packages)?;
    let next = manager.prepare(config, &old, false).await?;
    if write_bundles {
        let record = next.config.history.first().ok_or_else(Error::internal)?;
        packages::clear_fault(&mut tx, &record.id).await?;
        let automatic = record.actor == 0 && record.action == "restart";
        packages::reset_receipts(&mut tx, &record.id, &next.state.packages, automatic).await?;
        packages::reconfigure(&mut tx, &record.id, &next.state.packages, automatic).await?;
        if next.config.bundles.is_empty() {
            sqlx::query("DELETE FROM site_settings WHERE key='pluginPackages'")
                .execute(&mut *tx)
                .await?;
        } else {
            let data = packages::encode_bundles(&next.config.bundles)?;
            sqlx::query(
                "INSERT INTO site_settings(key,value) VALUES ('pluginPackages',$1)
                         ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            )
            .bind(data)
            .execute(&mut *tx)
            .await?;
        }
    }
    let json = serde_json::to_string(&next.config).map_err(|_| Error::internal())?;
    sqlx::query(
        "INSERT INTO site_settings(key,value) VALUES ('pluginCenter',$1)
                ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .bind(json)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    // No await between successful commit and publication. Failed candidates
    // are dropped, releasing only their newly prepared resources.
    manager.publish(next);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugins::SEARCH_DEFAULT;
    use serde_json::json;
    use sqlx::postgres::PgPoolOptions;

    fn runtime() -> Arc<Manager> {
        let pool = PgPoolOptions::new()
            .connect_lazy("postgres://127.0.0.1:1/unused")
            .unwrap();
        let shared = Shared::from_parts(
            pool,
            String::new(),
            false,
            String::new(),
            None,
            crate::themes::default_theme(),
        );
        let policy = Policy {
            disabled: vec![],
            provider: SEARCH_DEFAULT.into(),
        };
        Manager::new(shared, policy, Config::default()).unwrap()
    }

    fn apply(manager: &Manager, id: &str, action: &str) {
        let old = manager.current.load_full();
        let mut config = old.config.clone();
        let command = Command {
            id: id.into(),
            action: action.into(),
            revision: config.revision,
            value: None,
            _csrf: None,
        };
        config.update(&manager.policy, command, 1).unwrap();
        manager.publish(manager.stage(config, &old, false).unwrap());
    }

    #[tokio::test]
    async fn late_writer_invalidates_current_cache_without_redispatching_the_event() {
        let manager = runtime();
        let outgoing = manager.current.load_full();
        let data = outgoing
            .state
            .cached("post".into(), async { Ok(json!(1)) })
            .await
            .unwrap();
        apply(&manager, "article.related", "restart");
        let reused = manager
            .current
            .load_full()
            .state
            .cached("post".into(), async { panic!("unexpected cache miss") })
            .await
            .unwrap();
        assert!(Arc::ptr_eq(&data, &reused));
        apply(&manager, "comments", "disable");
        let active = manager.current.load_full();
        assert!(outgoing.state.extensions.modules.comments());
        assert!(!active.state.extensions.modules.comments());
        let new_data = active
            .state
            .cached("post".into(), async { Ok(json!(2)) })
            .await
            .unwrap();
        assert_eq!(*new_data, json!(2));
        outgoing.state.emit(Event::AdminChanged {
            resource: "posts",
            id: Some(1),
        });
        let latest = active
            .state
            .cached("post".into(), async { Ok(json!(3)) })
            .await
            .unwrap();
        assert_eq!(*latest, json!(3));
        assert_eq!(*data, json!(1));
        // AppState only keeps a weak reference back to the manager.
        drop(manager);
        assert!(active.state.manager.upgrade().is_none());
    }
}
