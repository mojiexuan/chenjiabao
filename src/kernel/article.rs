//! Trusted native SSR extensions. Inputs contain public data only. Renderers
//! must escape dynamic text/URLs just like built-in Askama/Rust components.
use super::{Chain, Handler};
use serde_json::Value;
use std::borrow::Cow;

pub struct Article<'a> {
    pub theme: &'static crate::themes::Theme,
    pub(crate) options: &'a crate::plugins::options::Options,
    pub post: &'a Value,
    pub related: &'a [Value],
    pub canonical: &'a str,
}

#[derive(Clone, Copy, Debug)]
pub enum Slot {
    BeforeContent,
    AfterContent,
    AfterArticle,
}

// None means "unchanged". No allocation is required just to pass a long article
// through a filter, and the shared public cache always retains the original HTML.
pub type Filter = fn(&Article<'_>, &str) -> Option<String>;
pub type Render = fn(&Article<'_>) -> String;

#[derive(Default)]
pub struct ArticleExtensions {
    pub(super) filters: Chain<Filter>,
    pub(super) share: Option<Handler<Render>>,
    slots: [Chain<Render>; 3],
}

impl ArticleExtensions {
    /// A native renderer can trip its latch on another page in this mount.
    pub(crate) fn healthy(&self) -> bool {
        let active = |flag: &std::sync::Arc<std::sync::atomic::AtomicBool>| {
            !flag.load(std::sync::atomic::Ordering::Relaxed)
        };
        self.filters
            .iter()
            .all(|h| h.failed.as_ref().is_none_or(active))
            && self
                .share
                .iter()
                .chain(self.slots.iter().flat_map(Chain::iter))
                .all(|h| h.failed.as_ref().is_none_or(active))
    }

    pub(super) fn register(&mut self, slot: Slot, renderer: Handler<Render>) {
        self.slots[slot as usize].insert(renderer);
    }

    pub fn filter<'a>(&self, view: &Article<'_>, raw: &'a str) -> Cow<'a, str> {
        let mut html = Cow::Borrowed(raw);
        for handler in self.filters.iter() {
            if let Some(replacement) = handler.invoke(|f| f(view, &html)).flatten() {
                html = Cow::Owned(replacement);
            }
        }
        html
    }

    pub fn render(&self, slot: Slot, view: &Article<'_>) -> String {
        let mut items = self.slots[slot as usize]
            .iter()
            .filter_map(|handler| handler.invoke(|f| f(view)));
        let mut html = items.next().unwrap_or_default();
        for tail in items {
            html.push_str(&tail);
        }
        html
    }

    pub fn share(
        &self,
        view: &Article<'_>,
        default: impl FnOnce(&Article<'_>) -> String,
    ) -> String {
        self.share
            .as_ref()
            .and_then(|h| h.invoke(|f| f(view)))
            .unwrap_or_else(|| default(view))
    }
}
