//! Each trusted business module owns its SQL, handlers and SSR in one
//! supervised copy of this executable. Only the host publishes snapshots.
pub(crate) mod aggregate;
mod rpc;
mod transport;
pub(crate) use aggregate::Query;
pub(crate) use rpc::{
    article, defer_cleanup, encoded_owner, first_page, forward, mount, my_comments, notify, query,
    record, toolbox,
};

use crate::{
    AppState, Error, Result, db,
    kernel::{Module, Modules},
    state::Shared,
};
use std::{collections::HashSet, env, sync::Arc};
use transport::Worker;

#[derive(Default)]
pub(crate) struct Fleet {
    workers: [Option<Arc<Worker>>; 4],
    quarantined: Vec<Module>,
    reasons: [Option<&'static str>; 4],
}

impl Fleet {
    fn get(&self, module: Module) -> Option<&Arc<Worker>> {
        self.workers[(module as u8).trailing_zeros() as usize].as_ref()
    }

    pub(super) fn prepare(
        modules: Modules,
        previous: Option<&Self>,
        changed: &HashSet<&str>,
        restore: bool,
    ) -> Result<Self> {
        let mut fleet = Self::default();
        // libtest is not a server executable. tests/run.mjs exercises the
        // actual process tree using a private copy of the release binary.
        if cfg!(test) {
            return Ok(fleet);
        }
        for module in Module::ALL.into_iter().filter(|m| modules.has(*m)) {
            let index = (module as u8).trailing_zeros() as usize;
            if let Some(old) = previous.filter(|_| !changed.contains(module.id())) {
                if old.quarantined.contains(&module) {
                    fleet.reasons[index] = old.reasons[index];
                    fleet.quarantined.push(module);
                    continue;
                }
                if let Some(worker) = old.get(module) {
                    if worker.healthy() {
                        fleet.workers[index] = Some(worker.clone());
                    } else {
                        tracing::error!(plugin = module.id(), "业务插件进程已隔离");
                        fleet.reasons[index] = Some(worker.reason());
                        fleet.quarantined.push(module);
                    }
                    continue;
                }
            }
            match transport::spawn(module) {
                Ok(worker) => fleet.workers[index] = Some(Arc::new(worker)),
                Err(error) if restore => {
                    tracing::error!(plugin=module.id(),%error,"业务插件启动失败，已隔离");
                    fleet.quarantined.push(module);
                }
                Err(error) => return Err(error),
            }
        }
        Ok(fleet)
    }

    pub(super) fn observe(&self, out: &mut Vec<super::monitor::Status>) {
        for module in Module::ALL {
            let worker = self.get(module);
            let fault = self.quarantined.contains(&module).then(|| {
                self.reasons[(module as u8).trailing_zeros() as usize]
                    .unwrap_or("业务进程启动失败")
                    .to_owned()
            });
            let retryable = fault.as_deref() != Some("业务进程响应无效");
            out.push(super::monitor::Status::new(
                module.id(),
                "",
                true,
                worker.is_some() || fault.is_some(),
                worker.map(|w| w.meter()),
                fault,
                retryable,
            ));
        }
    }

    pub(super) fn quarantined(&self) -> &[Module] {
        &self.quarantined
    }

    pub(super) fn failed(&self) -> bool {
        self.workers
            .iter()
            .flatten()
            .any(|worker| !worker.healthy())
    }

    pub(crate) fn badges(&self) -> Option<(i64, i64)> {
        rpc::badges()
    }

    fn worker(&self, module: Module) -> Result<&Worker> {
        self.get(module)
            .filter(|p| p.healthy())
            .map(Arc::as_ref)
            .ok_or_else(Error::not_found)
    }
}

pub(crate) fn serve(module: Module) -> std::result::Result<(), Box<dyn std::error::Error>> {
    super::sandbox::platform::restrict_native()?;
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let result = runtime.block_on(async {
        let db = db::pool().await?;
        let shared = Shared::from_parts(
            db,
            env::var("NUXT_SESSION_PASSWORD").unwrap_or_default(),
            env::var("NODE_ENV").as_deref() != Ok("development"),
            env::var("NUXT_PUBLIC_SITE_URL").unwrap_or_default(),
            None,
            crate::themes::default_theme(),
        );
        // No Live::start, other workers, periodic sync or listening sockets.
        // The host supplies the request's immutable options and module mask.
        let state = AppState::mount(
            shared,
            Default::default(),
            crate::kernel::Extensions::for_worker(module),
            Default::default(),
            Default::default(),
            Default::default(),
            None,
        );
        let routes = match module {
            Module::Comments => super::comments::router(),
            Module::Links => super::links::router(),
            Module::Gallery => super::gallery::router(),
            Module::Toolbox => super::toolbox::router(),
        }
        .merge(crate::admin::encoded_router())
        .layer(axum::extract::DefaultBodyLimit::max(3 << 20))
        .with_state(state.clone());
        transport::serve(move |input| rpc::dispatch(module, state.clone(), routes.clone(), input))
            .await?;
        Ok(())
    });
    runtime.shutdown_timeout(std::time::Duration::from_millis(100));
    result
}
