use super::{Command, Config, Panel, Policy, stale};
use crate::{
    AppState, Error, Result, http_app,
    kernel::{Event, Kernel, Lifecycle},
    plugins::options::Options,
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
    let value: Option<String> =
        sqlx::query_scalar("SELECT value FROM site_settings WHERE key='pluginCenter'")
            .fetch_optional(db)
            .await?;
    match value {
        None => Ok(Config::default()),
        Some(json) => serde_json::from_str(&json).map_err(|e| {
            tracing::error!(error = %e, "无法解析插件配置，已拒绝加载");
            Error::internal()
        }),
    }
}

/// Read the effective configuration without starting lifecycle hooks or binding
/// a port. The existing --list-plugins command remains usable offline.
pub(crate) async fn configured(db: &sqlx::PgPool) -> Result<Kernel> {
    let config = load(&mut *db.acquire().await?).await?;
    Options::parse(&config.values)?;
    Policy::environment()
        .kernel(&config)
        .map_err(Error::bad_request)
}

struct Candidate {
    config: Config,
    kernel: Kernel,
    options: Options,
    lifecycle: Lifecycle,
}

impl Candidate {
    fn prepare(policy: &Policy, config: Config, previous: Option<&Snapshot>) -> Result<Self> {
        let kernel = policy.kernel(&config).map_err(Error::bad_request)?;
        let options = Options::parse(&config.values)?;
        // A replica may skip revisions. If the journal no longer covers that
        // interval, safely recreate all instances instead of guessing.
        let from = previous.map_or(0, |s| s.config.revision);
        let events = config.history.iter().take_while(|e| e.revision > from);
        let changed = events.clone().map(|e| e.id.as_str()).collect();
        let reusable =
            previous.filter(|_| from.checked_add(events.count() as u64) == Some(config.revision));
        let lifecycle = Lifecycle::prepare(
            &kernel.active,
            &config.values,
            reusable.map(|s| &s.state.lifecycle),
            changed,
        )
        .map_err(|reason| {
            tracing::error!(%reason, "无法启动插件，已放弃此次装配");
            Error::internal()
        })?;
        Ok(Self {
            config,
            kernel,
            options,
            lifecycle,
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
            previous,
        );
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

impl Manager {
    fn new(shared: Arc<Shared>, policy: Policy, config: Config) -> Result<Arc<Self>> {
        let initial = Candidate::prepare(&policy, config, None)?;
        tracing::info!(
            plugins = initial.kernel.active.len(),
            search = initial.kernel.search_provider,
            revision = initial.config.revision,
            "插件装配完成"
        );
        Ok(Arc::new_cyclic(|weak| Manager {
            policy,
            writer: Mutex::new(()),
            current: ArcSwap::from_pointee(initial.mount(shared, weak.clone(), None)),
        }))
    }

    pub(crate) fn invalidate_newer_view(&self, source: &AppState, event: Event<'_>) {
        let current = self.current.load();
        if !Arc::ptr_eq(&current.state.config, &source.config) {
            crate::plugins::invalidate_view(&current.state, event);
        }
    }

    fn stage(&self, config: Config, old: &Snapshot) -> Result<Arc<Snapshot>> {
        let next = Candidate::prepare(&self.policy, config, Some(old))?;
        Ok(Arc::new(next.mount(
            old.state.shared.clone(),
            old.state.manager.clone(),
            Some(&old.state),
        )))
    }

    fn publish(&self, next: Arc<Snapshot>) {
        let revision = next.config.revision;
        self.current.store(next);
        tracing::info!(revision, "插件变更已生效");
    }

    async fn sync(&self) -> Result<()> {
        let Ok(_guard) = self.writer.try_lock() else {
            return Ok(());
        };
        let old = self.current.load_full();
        let mut db = old.state.db.acquire().await?;
        let config = load(&mut db).await?;
        drop(db);
        if config.revision > old.config.revision {
            self.publish(self.stage(config, &old)?);
        }
        Ok(())
    }
}

pub(crate) async fn panel(state: &AppState) -> Result<Panel> {
    let manager = state.manager.upgrade().ok_or_else(Error::internal)?;
    Ok(manager.current.load().config.panel(&manager.policy))
}

pub(crate) async fn change(state: &AppState, command: Command, actor: i64) -> Result<()> {
    let manager = state.manager.upgrade().ok_or_else(Error::internal)?;
    let _guard = manager.writer.lock().await;
    let old = manager.current.load_full();
    if command.revision != old.config.revision {
        return Err(stale());
    }
    let mut tx = state.db.begin().await?;
    // Serialize even the very first write when there is no row to lock.
    sqlx::query("SELECT pg_advisory_xact_lock(682146715)")
        .execute(&mut *tx)
        .await?;
    let mut config = load(&mut tx).await?;
    if config.revision != command.revision {
        tx.rollback().await?;
        if config.revision > old.config.revision {
            manager.publish(manager.stage(config, &old)?);
        }
        return Err(stale());
    }
    config.update(&manager.policy, command, actor)?;
    let next = manager.stage(config, &old)?;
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
        manager.publish(manager.stage(config, &old).unwrap());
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
