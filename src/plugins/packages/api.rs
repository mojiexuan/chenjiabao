//! The guest never sees a RequestContext, database handle, or the union of
//! another plugin's permissions. Only these host projections cross the ABI.
use super::{Command, Info, Program, components, events::Notification, runtime};
use crate::{AppState, Error, Result, plugins::sandbox::MAX_INPUT_BYTES};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::Arc;

pub(super) const SITE: &str = "data.site";
pub(super) const POSTS: &str = "data.posts";
pub(super) const COMPONENTS: &str = "ui.components";
pub(super) const ADMIN: &str = "admin.page";
pub(super) const EVENTS: [&str; 3] = ["events.posts", "events.comments", "events.links"];
pub(super) const STORAGE: &str = "storage.private";
pub(super) const ROUTES: &str = "routes.public";
pub(super) const TASKS: &str = "tasks.interval";
pub(super) const SHARE: &str = "override.share";

pub(super) fn validate(list: &[String]) -> Result<()> {
    if list.len() > 11
        || list.iter().enumerate().any(|(i, key)| {
            !(matches!(
                key.as_str(),
                SITE | POSTS | COMPONENTS | ADMIN | STORAGE | ROUTES | TASKS | SHARE
            ) || EVENTS.contains(&key.as_str()))
                || list[..i].contains(key)
        })
    {
        return Err(Error::bad_request("存在重复或未知的插件权限"));
    }
    Ok(())
}

impl Info {
    pub(super) fn allows(&self, key: &str) -> bool {
        self.grants.iter().any(|p| p == key)
    }
    pub(super) fn check_grants(&self, grants: &[String]) -> Result<()> {
        validate(grants)?;
        if grants.iter().any(|p| !self.permissions.contains(p)) {
            return Err(Error::bad_request("不能授予插件未声明的权限"));
        }
        Ok(())
    }
    pub(super) fn authorize(&mut self, grants: Vec<String>) -> Result<()> {
        self.check_grants(&grants)?;
        self.grants = grants;
        Ok(())
    }
}

impl Command {
    pub(super) fn grants(&self) -> Result<Vec<String>> {
        let mut grants = Vec::new();
        for (field, key) in [
            (&self.grant_site, SITE),
            (&self.grant_posts, POSTS),
            (&self.grant_components, COMPONENTS),
            (&self.grant_admin, ADMIN),
            (&self.grant_event_posts, EVENTS[0]),
            (&self.grant_event_comments, EVENTS[1]),
            (&self.grant_event_links, EVENTS[2]),
            (&self.grant_routes, ROUTES),
            (&self.grant_storage, STORAGE),
            (&self.grant_tasks, TASKS),
            (&self.grant_share, SHARE),
        ] {
            match field.as_deref() {
                None => (),
                Some("1") => grants.push(key.to_owned()),
                _ => return Err(Error::bad_request("插件授权参数无效")),
            }
        }
        Ok(grants)
    }
}

#[derive(Default)]
pub(super) struct Needs {
    site: bool,
    posts: bool,
    stores: BTreeMap<String, u64>,
}

impl Needs {
    pub(super) fn collect<'a>(entries: impl Iterator<Item = &'a Info>) -> Self {
        let mut needs = Self::default();
        for info in entries {
            needs.site |= info.allows(SITE);
            needs.posts |= info.allows(POSTS);
            if info.allows(STORAGE) {
                needs.stores.insert(info.id.clone(), info.epoch);
            }
        }
        needs
    }

    pub(super) async fn load(&self, state: &AppState, settings: &Value) -> Snapshot {
        self.snapshot(state, settings, std::time::Duration::from_millis(100))
            .await
    }

    // An optional block can be omitted after a short timeout. A dedicated
    // route needs its store and should distinguish a transient error from 404.
    pub(super) async fn route(&self, state: &AppState, settings: &Value) -> Result<Snapshot> {
        let data = self
            .snapshot(state, settings, std::time::Duration::from_secs(1))
            .await;
        if data.stores.len() != self.stores.len() {
            return Err(Error::new(
                axum::http::StatusCode::SERVICE_UNAVAILABLE,
                "插件存储暂不可用",
            ));
        }
        Ok(data)
    }
    async fn snapshot(
        &self,
        state: &AppState,
        settings: &Value,
        budget: std::time::Duration,
    ) -> Snapshot {
        let site = self.site.then(|| Site::public(settings));
        let posts = if self.posts {
            // Coalesce concurrent requests, and reuse the site's normal
            // invalidation on post mutations. Never cache a database error.
            let result = tokio::time::timeout(std::time::Duration::from_millis(100),
                state.cached("plugins:recent".into(), async {
                    let query = format!("SELECT p.title, p.slug FROM posts p WHERE {}
                         ORDER BY p.published_at DESC, p.id DESC LIMIT 5", crate::content::LIVE);
                    let rows: Vec<(String, String)> = sqlx::query_as(&query).fetch_all(&state.db).await?;
                    Ok(Value::Array(rows.into_iter().map(|(title,slug)| {
                        json!({"title":short(&title, 96),"path":format!("/posts/{}",crate::site::encode(&slug))})
                    }).collect()))
                })).await;
            match result {
                Ok(Ok(posts)) => Some(posts),
                _ => {
                    tracing::warn!("插件文章摘要暂不可用");
                    None
                }
            }
        } else {
            None
        };
        let stores = runtime::read_stores(&state.db, &self.stores, budget).await;
        Snapshot {
            site,
            posts,
            stores,
        }
    }
}

fn short(input: &str, limit: usize) -> &str {
    input
        .char_indices()
        .nth(limit)
        .map_or(input, |(i, _)| &input[..i])
}

#[derive(Serialize)]
struct Site {
    name: String,
    description: String,
}
impl Site {
    fn public(settings: &Value) -> Self {
        Self {
            name: short(settings["siteName"].as_str().unwrap_or_default(), 64).into(),
            description: short(
                settings["siteDescription"].as_str().unwrap_or_default(),
                160,
            )
            .into(),
        }
    }
}

#[derive(Default)]
pub(super) struct Snapshot {
    site: Option<Site>,
    posts: Option<Arc<Value>>,
    stores: BTreeMap<String, runtime::Store>,
}

#[derive(Serialize)]
struct Data<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    site: Option<&'a Site>,
    #[serde(skip_serializing_if = "Option::is_none")]
    posts: Option<&'a [Value]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    storage: Option<&'a runtime::Store>,
}

#[derive(Serialize)]
struct Input<'a> {
    kind: &'static str,
    title: &'a str,
    path: &'a str,
    permissions: &'a [String],
    data: Data<'a>,
    #[serde(skip_serializing_if = "Option::is_none")]
    event: Option<&'a Notification>,
    #[serde(skip_serializing_if = "Option::is_none")]
    timestamp: Option<i64>,
}

impl Snapshot {
    fn data(&self) -> Data<'_> {
        Data {
            site: self.site.as_ref(),
            storage: None,
            posts: self
                .posts
                .as_deref()
                .and_then(Value::as_array)
                .map(Vec::as_slice),
        }
    }

    pub(super) fn key(&self, mut page: String) -> String {
        if self.site.is_some() || self.posts.is_some() {
            page.push_str(&serde_json::to_string(&self.data()).expect("public data serializes"));
        }
        if !self.stores.is_empty() {
            page.push_str(&serde_json::to_string(&self.stores).expect("plugin data serializes"));
        }
        page
    }

    pub(super) fn render(
        &self,
        info: &Info,
        program: &Program,
        kind: &'static str,
        title: &str,
        path: &str,
    ) -> Result<String> {
        let raw = self.call(info, program, kind, title, path)?;
        components::html(&raw, info.allows(COMPONENTS))
    }

    pub(super) fn call(
        &self,
        info: &Info,
        program: &Program,
        kind: &'static str,
        title: &str,
        path: &str,
    ) -> Result<String> {
        let mut data = self.data();
        if !info.allows(SITE) {
            data.site = None;
        }
        if !info.allows(POSTS) {
            data.posts = None;
        }
        if info.allows(STORAGE) {
            let Some(store) = self.stores.get(&info.id) else {
                // Never confuse an unavailable database with empty guest state.
                return Ok(String::new());
            };
            data.storage = Some(store);
        }
        let mut request = Input {
            kind,
            title,
            path,
            permissions: &info.grants,
            data,
            event: None,
            timestamp: None,
        };
        // Drop whole entries instead of chopping UTF-8 strings or JSON.
        loop {
            let input = serde_json::to_string(&request).map_err(|_| Error::internal())?;
            if input.len() <= MAX_INPUT_BYTES {
                return program.render(&input);
            }
            match request.data.posts {
                Some([rest @ .., _]) => request.data.posts = Some(rest),
                // A host input that does not fit the ABI is not a guest fault.
                _ => return Ok(String::new()),
            }
        }
    }
}

pub(super) fn notify(info: &Info, program: &Program, event: &Notification) -> Result<String> {
    if !info.allows(event.permission()) {
        return Err(Error::bad_request("未订阅此事件"));
    }
    let request = Input {
        kind: "event",
        title: "",
        path: "",
        permissions: &info.grants,
        data: Data {
            site: None,
            posts: None,
            storage: None,
        },
        event: Some(event),
        timestamp: None,
    };
    let input = serde_json::to_string(&request).map_err(|_| Error::internal())?;
    components::event_text(&program.render(&input)?)
}

pub(super) fn task(
    info: &Info,
    program: &Program,
    store: &runtime::Store,
    timestamp: i64,
) -> Result<runtime::Update> {
    let request = Input {
        kind: "task",
        title: "",
        path: "",
        permissions: &info.grants,
        data: Data {
            site: None,
            posts: None,
            storage: info.allows(STORAGE).then_some(store),
        },
        event: None,
        timestamp: Some(timestamp),
    };
    let input = serde_json::to_string(&request).map_err(|_| Error::internal())?;
    runtime::update(&program.render(&input)?, info.allows(STORAGE))
}

pub(super) fn probe(program: &Program, info: &Info, path: &str) -> Result<()> {
    // Exercise every declared interface with synthetic inputs only. Probing
    // never grants access to live data or publishes output or event receipts.
    let mut example = info.clone();
    example.grants.clone_from(&info.permissions);
    let data = Snapshot {
        stores: BTreeMap::from([(info.id.clone(), runtime::Store::default())]),
        site: Some(Site {
            name: "示例站点".into(),
            description: "站点介绍".into(),
        }),
        posts: Some(Arc::new(
            json!([{"title":"示例文章","path":"/posts/example"}]),
        )),
    };
    if info.slot != "none" {
        data.render(&example, program, "page", "示例标题", path)?;
    }
    if example.allows(ADMIN) {
        data.render(
            &example,
            program,
            "admin",
            &info.name,
            &format!("/admin/plugins/packages/{}", info.id),
        )?;
    }
    for event in Notification::samples() {
        if example.allows(event.permission()) {
            notify(&example, program, &event)?;
        }
    }
    super::routes::probe(&data, &example, program)?;
    if example.allows(TASKS) {
        task(&example, program, &runtime::Store::new(), 1_700_000_000)?;
    }
    Ok(())
}
