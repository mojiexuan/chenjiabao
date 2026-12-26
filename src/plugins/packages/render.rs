//! A plan and its cache belong to one immutable grant set. Only public,
//! host-rendered fragments are shared. Admin pages never use this cache.
use super::{Loaded, SLOTS, api};
use crate::{AppState, Context, Error, Result, esc, plugins::sandbox::MAX_INPUT_BYTES};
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
    needs: api::Needs,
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
        let needs = api::Needs::collect(plugins.iter().map(|p| &p.info));
        Some(Self {
            plugins,
            cache,
            needs,
        })
    }

    pub(crate) async fn render(
        &self,
        state: &AppState,
        settings: &serde_json::Value,
        title: &str,
        path: &str,
    ) -> Option<Arc<Blocks>> {
        let page = input(title, path);
        let len = page.len();
        if len > MAX_INPUT_BYTES {
            return None;
        }
        let data = self.needs.load(state, settings).await;
        let key = data.key(page);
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
                let title = title.to_owned();
                let path = path.to_owned();
                tokio::task::spawn_blocking(move || {
                    let _permit = permit;
                    Arc::new(render(&plugins, &key[..len], &data, &title, &path))
                })
                .await
                .map_err(|_| ())
            })
            .await
            .ok()
    }
}

fn render(
    plugins: &[Loaded],
    input: &str,
    data: &api::Snapshot,
    title: &str,
    path: &str,
) -> Blocks {
    let mut blocks = Blocks::default();
    for plugin in plugins {
        let info = &plugin.info;
        let Some(program) = plugin.program.as_ref() else {
            continue;
        };
        let value = catch_unwind(AssertUnwindSafe(|| {
            if info.api == 1 {
                program.render(input).map(|text| esc(&text))
            } else {
                data.render(info, program, "page", title, path)
            }
        }));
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
        let extra = if info.api == 2 {
            " [overflow-wrap:anywhere]"
        } else {
            ""
        };
        let _ = write!(
            target,
            r#"<aside data-extension="{}" class="{class} mt-8 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted{extra}">{}</aside>"#,
            info.id, text
        );
    }
    blocks
}

pub(crate) struct AdminPage {
    pub name: String,
    pub html: String,
}

pub(crate) async fn admin_page(state: &AppState, ctx: &Context, id: &str) -> Result<AdminPage> {
    let entry = state
        .packages
        .entries
        .get(id)
        .filter(|p| p.info.enabled && p.info.allows(api::ADMIN))
        .ok_or_else(Error::not_found)?;
    let program = entry.program.clone().ok_or_else(Error::not_found)?;
    let info = entry.info.clone();
    let data = api::Needs::collect(std::iter::once(&info))
        .load(state, &ctx.settings)
        .await;
    let permit = state.wasm_cpu.clone().try_acquire_owned().map_err(|_| {
        Error::new(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "插件繁忙，请稍后重试",
        )
    })?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let path = format!("/admin/plugins/packages/{}", info.id);
        let html = data.render(&info, &program, "admin", &info.name, &path)?;
        Ok(AdminPage {
            name: info.name,
            html,
        })
    })
    .await
    .map_err(|_| Error::internal())?
}
