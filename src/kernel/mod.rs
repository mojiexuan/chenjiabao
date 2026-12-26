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
    pub fn search<'a>(&self, db: &'a PgPool, query: &'a str) -> SearchResult<'a> {
        (self.search)(db, query)
    }
}

impl AppState {
    pub fn emit(&self, event: Event<'_>) {
        self.extensions.events.publish(self, event);
        self.packages.emit(self, event);
    }
}

struct Handler<T> {
    owner: &'static str,
    priority: i16,
    run: T,
}

impl<T: Copy> Handler<T> {
    fn invoke<R>(&self, f: impl FnOnce(T) -> R) -> Option<R> {
        match catch_unwind(AssertUnwindSafe(|| f(self.run))) {
            Ok(x) => Some(x),
            Err(_) => {
                tracing::error!(plugin = self.owner, "插件回调异常，已跳过本次回调");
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
}

impl Registrar<'_> {
    /// Resolved before installation, regardless of a provider's position in the list.
    pub fn modules(&self) -> Modules {
        self.modules
    }

    pub fn mount(&mut self, routes: Router<AppState>) {
        self.assembly.routes = std::mem::take(&mut self.assembly.routes).merge(routes);
    }

    pub fn on(&mut self, topic: Topic, priority: i16, listener: Listener) {
        self.assembly.events.subscribe(
            topic,
            Handler {
                owner: self.owner,
                priority,
                run: listener,
            },
        );
    }

    pub fn filter_article(&mut self, priority: i16, filter: Filter) {
        self.assembly.article.filters.insert(Handler {
            owner: self.owner,
            priority,
            run: filter,
        });
    }

    pub fn slot(&mut self, slot: Slot, priority: i16, render: Render) {
        self.assembly.article.register(
            slot,
            Handler {
                owner: self.owner,
                priority,
                run: render,
            },
        );
    }

    pub fn override_share(&mut self, render: Render) -> Registration {
        let target = &mut self.assembly.article.share;
        if let Some(previous) = target {
            return Err(format!("article.share 已由 {} 覆盖", previous.owner));
        }
        *target = Some(Handler {
            owner: self.owner,
            priority: 0,
            run: render,
        });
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
