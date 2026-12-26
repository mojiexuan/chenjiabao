//! Each published generation is immutable. Requests see only preselected
//! handlers, never the plugin graph or partially installed routes.
mod article;
mod events;
mod lifecycle;
mod modules;
mod registry;

use crate::{AppState, Result};
pub use article::{Article, ArticleExtensions, Filter, Render, Slot};
use axum::Router;
pub use events::{Event, Listener, Topic};
pub(crate) use lifecycle::Lifecycle;
pub use lifecycle::{Start, Stop};
pub use modules::{Module, Modules};
pub use registry::{Kernel, Plugin, Registry};
use serde_json::Value;
use sqlx::PgPool;
use std::{
    future::Future,
    panic::{AssertUnwindSafe, catch_unwind},
    pin::Pin,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

pub const API_VERSION: u16 = 1;
pub type Registration = std::result::Result<(), String>;
pub type SearchResult<'a> = Pin<Box<dyn Future<Output = Result<Value>> + Send + 'a>>;
pub type SearchProvider = for<'a> fn(&'a PgPool, &'a str) -> SearchResult<'a>;

/// Configuration is immutable once mounted. The default search implementation
/// and any replacement use the same validation and rate limits in content::get.
pub struct Extensions {
    pub modules: Modules,
    pub article: ArticleExtensions,
    events: events::Bus,
    search: SearchProvider,
}

impl Extensions {
    // Child processes never assemble the host registry, run unrelated install
    // hooks or inherit executable callbacks from another business module.
    pub(crate) fn for_worker(module: Module) -> Self {
        Self {
            modules: Modules::from_active(std::iter::once(module)),
            article: ArticleExtensions::default(),
            events: events::Bus::default(),
            search: |_, _| Box::pin(async { Err(crate::Error::not_found()) }),
        }
    }

    pub fn search<'a>(&self, db: &'a PgPool, query: &'a str) -> SearchResult<'a> {
        (self.search)(db, query)
    }
}

impl AppState {
    pub fn emit(&self, event: Event<'_>) {
        if crate::plugins::business::record(event) {
            self.invalidate();
            return;
        }
        self.extensions.events.publish(self, event);
        // The write transaction already queued Wasm delivery. A business
        // worker's IPC reply is only a hint to run the consumer sooner.
        self.wasm_events.notify_one();
    }
}

// Only an identified optional callback failure permits a cold-start retry.
// Validation errors remain fatal regardless of the IDs in their message.
struct StartupFailure {
    optional_owner: Option<&'static str>,
    reason: String,
}

impl StartupFailure {
    fn callback(plugin: &Plugin, reason: String) -> Self {
        Self {
            optional_owner: plugin.optional.then_some(plugin.id),
            reason,
        }
    }
}

impl From<String> for StartupFailure {
    fn from(reason: String) -> Self {
        Self {
            optional_owner: None,
            reason,
        }
    }
}

struct Handler<T> {
    owner: &'static str,
    priority: i16,
    run: T,
    failed: Option<Arc<AtomicBool>>,
}

impl<T: Copy> Handler<T> {
    fn invoke<R>(&self, f: impl FnOnce(T) -> R) -> Option<R> {
        // One latch per optional owner per assembly. No other data is published
        // through it, and calls already in progress can finish independently.
        if self
            .failed
            .as_ref()
            .is_some_and(|flag| flag.load(Ordering::Relaxed))
        {
            return None;
        }
        match catch_unwind(AssertUnwindSafe(|| f(self.run))) {
            Ok(x) => Some(x),
            Err(_) => {
                if let Some(flag) = &self.failed {
                    if !flag.swap(true, Ordering::Relaxed) {
                        tracing::error!(
                            plugin = self.owner,
                            "插件回调异常，重新装配前已暂停该插件的扩展回调"
                        );
                    }
                } else {
                    tracing::error!(plugin = self.owner, "必需插件回调异常，已跳过本次回调");
                }
                None
            }
        }
    }
}

// Lower priority values run first. Ties retain dependency/registration order.
struct Chain<T>(Vec<Handler<T>>);
impl<T> Default for Chain<T> {
    fn default() -> Self {
        Self(Vec::new())
    }
}
impl<T> Chain<T> {
    fn insert(&mut self, handler: Handler<T>) {
        let i = self.0.partition_point(|h| h.priority <= handler.priority);
        self.0.insert(i, handler);
    }
    fn iter(&self) -> impl Iterator<Item = &Handler<T>> {
        self.0.iter()
    }
}

#[derive(Default)]
struct Assembly {
    routes: Router<AppState>,
    article: ArticleExtensions,
    events: events::Bus,
    providers: Vec<(&'static str, SearchProvider)>,
}

/// Plugins receive this only when assembling a candidate. Route conflicts fail
/// the entire build before publication. The host installs the security layers.
pub struct Registrar<'a> {
    owner: &'static str,
    modules: Modules,
    assembly: &'a mut Assembly,
    failed: Option<Arc<AtomicBool>>,
}

impl Registrar<'_> {
    fn handler<T>(&self, priority: i16, run: T) -> Handler<T> {
        Handler {
            owner: self.owner,
            priority,
            run,
            failed: self.failed.clone(),
        }
    }

    /// Resolved before installation, regardless of a provider's position in the list.
    pub fn modules(&self) -> Modules {
        self.modules
    }

    pub fn mount(&mut self, routes: Router<AppState>) {
        // Route panics share the owner's callback latch. HTTP validation
        // errors and unavailable infrastructure remain ordinary responses.
        let routes = if let Some(failed) = &self.failed {
            use axum::{
                extract::Request,
                http::StatusCode,
                middleware::{self, Next},
                response::IntoResponse,
            };
            use tower_http::catch_panic::CatchPanicLayer;
            let owner = self.owner;
            let gate = failed.clone();
            let trip = failed.clone();
            let unavailable =
                || (StatusCode::SERVICE_UNAVAILABLE, "插件暂时不可用").into_response();
            routes
                .route_layer(CatchPanicLayer::custom(move |_| {
                    if !trip.swap(true, Ordering::Relaxed) {
                        tracing::error!(
                            plugin = owner,
                            "可选插件路由异常，已隔离该插件的路由及扩展回调"
                        );
                    }
                    unavailable()
                }))
                .route_layer(middleware::from_fn(move |request: Request, next: Next| {
                    let blocked = gate.load(Ordering::Relaxed);
                    async move {
                        if blocked {
                            unavailable()
                        } else {
                            next.run(request).await
                        }
                    }
                }))
        } else {
            routes
        };
        self.assembly.routes = std::mem::take(&mut self.assembly.routes).merge(routes);
    }

    pub fn on(&mut self, topic: Topic, priority: i16, listener: Listener) {
        let handler = self.handler(priority, listener);
        self.assembly.events.subscribe(topic, handler);
    }

    pub fn filter_article(&mut self, priority: i16, filter: Filter) {
        let handler = self.handler(priority, filter);
        self.assembly.article.filters.insert(handler);
    }

    pub fn slot(&mut self, slot: Slot, priority: i16, render: Render) {
        let handler = self.handler(priority, render);
        self.assembly.article.register(slot, handler);
    }

    pub fn override_share(&mut self, render: Render) -> Registration {
        if let Some(previous) = &self.assembly.article.share {
            return Err(format!("article.share 已由 {} 覆盖", previous.owner));
        }
        self.assembly.article.share = Some(self.handler(0, render));
        Ok(())
    }

    pub fn search_provider(&mut self, search: SearchProvider) -> Registration {
        if self
            .assembly
            .providers
            .iter()
            .any(|(id, _)| *id == self.owner)
        {
            return Err("不能重复声明搜索服务".into());
        }
        self.assembly.providers.push((self.owner, search));
        Ok(())
    }
}

#[cfg(test)]
mod tests;
