//! Only the two public fields below cross into the guest. Output is escaped
//! before it is cached and can only be placed in a fixed text container.
use super::{Loaded, SLOTS};
use crate::{AppState, esc, plugins::sandbox::MAX_INPUT_BYTES};
use moka::future::Cache;
use std::{
    fmt::Write,
    panic::{AssertUnwindSafe, catch_unwind},
    sync::Arc,
};

#[derive(Default)]
pub(crate) struct Blocks {
    pub before: String,
    pub after: String,
    pub tail: String,
}

pub(crate) struct Plan {
    plugins: Arc<[Loaded]>,
    cache: Cache<String, Arc<Blocks>>,
}

#[derive(serde::Serialize)]
struct Page<'a> {
    title: &'a str,
    path: &'a str,
}

pub(super) fn input(title: &str, path: &str) -> String {
    serde_json::to_string(&Page { title, path }).expect("page strings serialize")
}

impl Plan {
    pub(super) fn new<'a>(entries: impl Iterator<Item = &'a Loaded>) -> Option<Self> {
        let plugins: Arc<[Loaded]> = entries.cloned().collect();
        if plugins.is_empty() {
            return None;
        }
        let cache = Cache::builder()
            .max_capacity(4 << 20)
            .weigher(|key: &String, b: &Arc<Blocks>| {
                (key.len() + b.before.capacity() + b.after.capacity() + b.tail.capacity()).max(4096)
                    as u32
            })
            .build();
        Some(Self { plugins, cache })
    }

    pub(crate) async fn render(
        &self,
        state: &AppState,
        title: &str,
        path: &str,
    ) -> Option<Arc<Blocks>> {
        let key = input(title, path);
        if key.len() > MAX_INPUT_BYTES {
            return None;
        }
        // Concurrent misses for this exact public input share a single job.
        // Never cache a result caused by worker pressure or cancellation.
        self.cache
            .try_get_with(key.clone(), async {
                let permit = tokio::time::timeout(
                    std::time::Duration::from_millis(20),
                    state.wasm_cpu.clone().acquire_owned(),
                )
                .await
                .map_err(|_| ())?
                .map_err(|_| ())?;
                let plugins = self.plugins.clone();
                tokio::task::spawn_blocking(move || {
                    let _permit = permit;
                    Arc::new(render(&plugins, &key))
                })
                .await
                .map_err(|_| ())
            })
            .await
            .ok()
    }
}

fn render(plugins: &[Loaded], input: &str) -> Blocks {
    let mut blocks = Blocks::default();
    for plugin in plugins {
        let info = &plugin.info;
        let Some(program) = plugin.program.as_ref() else {
            continue;
        };
        let value = catch_unwind(AssertUnwindSafe(|| program.render(input)));
        let Ok(Ok(text)) = value else {
            tracing::warn!(plugin=%info.id, "第三方插件运行失败，已跳过该输出");
            continue;
        };
        if text.is_empty() {
            continue;
        }
        let home = info.slot == SLOTS[0];
        let target = match info.slot.as_str() {
            "article.before-content" => &mut blocks.before,
            "article.after-article" => &mut blocks.tail,
            _ => &mut blocks.after,
        };
        let class = if home || info.slot == "article.after-article" {
            "container-page"
        } else {
            "prose-column"
        };
        let _ = write!(
            target,
            r#"<aside data-extension="{}" class="{class} mt-8 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted">{}</aside>"#,
            info.id,
            esc(&text)
        );
    }
    blocks
}
