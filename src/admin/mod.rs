use axum::{
    Extension, Json, Router,
    extract::{MatchedPath, OriginalUri, Query, State},
    http::{Method, StatusCode},
    response::Response,
    routing::{any, get},
};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::collections::HashMap;

use crate::{
    AppState, Context, Error, Result, esc, icon,
    kernel::{Event, Modules},
    layout,
};

mod dashboard;
mod editor;
mod fields;
mod forms;
mod gallery;
mod lists;
mod monitor;
mod packages;
mod pages;
mod plugins;
mod posts;
mod read;
mod settings;
mod shell;
mod themes;
mod toolbox;
mod ui;
mod validate;
mod write;

pub(crate) use read::badges;
pub use shell::nav_items;
type Params = HashMap<String, String>;

pub fn router() -> Router<AppState> {
    resources(
        &[
            "posts",
            "categories",
            "tags",
            "videos",
            "projects",
            "media",
            "timeline",
            "users",
            "socials",
            "settings",
        ],
        &["dashboard", "slug", "bulk/posts"],
    )
    .route("/admin", get(page))
    .route("/admin/", get(page))
    .route(themes::PATH, get(page).post(themes::activate))
    .route(monitor::PATH, get(monitor::page))
    .route("/api/admin/plugins/monitor", get(monitor::api))
    .route(
        themes::PACKAGES,
        get(themes::packages).post(themes::uninstall),
    )
    .route(themes::UPLOAD, axum::routing::post(themes::upload))
    .route(plugins::PATH, get(plugins::page).post(plugins::change))
    .route(packages::PATH, get(packages::page).post(packages::change))
    .route(packages::PREVIEW, axum::routing::post(packages::preview))
    .route(packages::DETAIL, get(packages::detail))
    .route(ENCODED_API, any(api))
}

// Old API clients could percent-encode resource names. Keep that spelling
// working while dispatching regular requests through the registered routes.
const ENCODED_API: &str = "/api/admin/{*encoded}";

pub(crate) fn encoded_router() -> Router<AppState> {
    Router::new().route(ENCODED_API, any(api))
}

pub fn comments_router() -> Router<AppState> {
    resources(&["comments"], &["bulk/comments"])
}

pub fn gallery_router() -> Router<AppState> {
    resources(&["albums"], &["photos"])
}

pub fn links_router() -> Router<AppState> {
    resources(&["links"], &[])
}

pub fn toolbox_router() -> Router<AppState> {
    resources(&["toolbox"], &["tool-categories", "tools"])
}

// Each plugin registers its own resource prefixes.
fn resources(pages: &[&str], api_only: &[&str]) -> Router<AppState> {
    let mut routes = Router::new();
    for &name in pages {
        let path = format!("/admin/{name}");
        routes = routes
            .route(&path, get(page))
            .route(&format!("{path}/"), get(page));
        if matches!(name, "posts" | "albums") {
            routes = routes.route(&format!("{path}/{{*detail}}"), get(page));
        }
    }
    for name in pages.iter().chain(api_only) {
        let path = format!("/api/admin/{name}");
        routes = routes
            .route(&path, any(api))
            .route(&format!("{path}/"), any(api))
            .route(&format!("{path}/{{*operation}}"), any(api));
    }
    routes
}

fn check_resource(modules: Modules, parts: &[&str]) -> Result<()> {
    if parts.iter().all(|part| modules.admin_enabled(part)) {
        Ok(())
    } else {
        Err(Error::not_found())
    }
}

fn ensure_admin(ctx: &Context) -> Result<&Value> {
    let user = ctx
        .user
        .as_ref()
        .ok_or_else(|| Error::new(StatusCode::UNAUTHORIZED, "请先登录"))?;
    if user["role"] != "super_admin" {
        return Err(Error::new(StatusCode::FORBIDDEN, "需要超级管理员权限"));
    }
    Ok(user)
}

fn admin_id(ctx: &Context) -> Result<i64> {
    ensure_admin(ctx)?["id"]
        .as_i64()
        .filter(|id| *id > 0)
        .ok_or_else(|| Error::new(StatusCode::UNAUTHORIZED, "请重新登录"))
}

fn id_of(raw: &str) -> Result<i32> {
    raw.parse::<i32>()
        .ok()
        .filter(|id| *id > 0)
        .ok_or_else(|| Error::bad_request("ID 不合法"))
}

async fn page(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    OriginalUri(uri): OriginalUri,
    Query(q): Query<Params>,
) -> Result<Response> {
    ensure_admin(&ctx)?;
    let decoded = percent_encoding::percent_decode_str(uri.path())
        .decode_utf8()
        .map_err(|_| Error::not_found())?;
    let path = decoded.trim_end_matches('/');
    let route = path
        .strip_prefix("/admin")
        .unwrap_or_default()
        .trim_start_matches('/');
    let (kind, sub) = route.split_once('/').unwrap_or((route, ""));
    check_resource(ctx.modules, &[kind])?;
    let info = shell::menu(path).ok_or_else(Error::not_found)?;
    let ((body, title), counts) = tokio::try_join!(
        pages::render(&s, &ctx, kind, sub, &q, info.1),
        read::badges(&s, ctx.modules)
    )?;
    let full = shell::frame(&ctx, path, &title, &body, counts);
    let title = match kind {
        "posts" if !sub.is_empty() && sub != "new" => format!("编辑：{title}"),
        "posts" | "categories" | "tags" | "videos" | "albums" | "links" | "comments" | "users"
            if sub.is_empty() =>
        {
            format!("{title}管理")
        }
        _ => title,
    };
    Ok(document(&ctx, &title, &full))
}

fn document(ctx: &Context, title: &str, full: &str) -> Response {
    layout(
        ctx,
        &format!("{} · 管理后台 · {}", title, text(&ctx.settings, "siteName")),
        r#"<meta name="robots" content="noindex,nofollow">"#,
        full,
        crate::Layout::Admin,
    )
}

async fn api(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    route: MatchedPath,
    OriginalUri(uri): OriginalUri,
    Query(query): Query<Params>,
    method: Method,
    body: axum::body::Bytes,
) -> Result<Json<Value>> {
    let user = ensure_admin(&ctx)?;
    if route.as_str() == ENCODED_API && !uri.path().contains('%') {
        return Err(Error::not_found());
    }
    let path = percent_encoding::percent_decode_str(
        uri.path()
            .strip_prefix("/api/admin/")
            .ok_or_else(Error::not_found)?,
    )
    .decode_utf8()
    .map_err(|_| Error::not_found())?;
    let parts: Vec<_> = path.trim_end_matches('/').split('/').collect();
    let parts = parts.as_slice();
    check_resource(ctx.modules, parts)?;
    let db = &s.db;
    if method == Method::GET || method == Method::HEAD {
        let data = match parts {
            ["dashboard"] => dashboard::data(&s, ctx.modules).await?,
            ["settings"] => (*ctx.settings).clone(),
            ["posts" | "comments" | "media" | "users"] => {
                read::paged(&s, parts[0], &query, ctx.modules).await?
            }
            [kind] => read::list(db, kind).await?,
            [kind @ ("posts" | "albums"), id] => read::detail(db, kind, id_of(id)?).await?,
            _ => return Err(Error::not_found()),
        };
        return Ok(Json(data));
    }
    let b: Value = if method == Method::DELETE {
        json!({})
    } else {
        serde_json::from_slice(&body).map_err(|_| Error::bad_request("请求内容格式错误"))?
    };
    if !b.is_object() {
        return Err(Error::bad_request("请提交对象"));
    }
    let v = match (method.as_str(), parts) {
        ("POST", ["slug"]) => {
            json!({"slug":validate::slugify(validate::string(&b,"title",255,true)?)})
        }
        ("POST", ["posts"]) => posts::save(db, None, &b).await?,
        ("PUT", ["posts", id]) => posts::save(db, Some(id_of(id)?), &b).await?,
        ("POST", ["posts", id, "toggle"]) => posts::toggle(db, id_of(id)?, &b).await?,
        ("POST", ["bulk", kind]) => write::bulk(db, kind, &b).await?,
        ("POST", ["albums", id, "photos"]) => write::photos(db, id_of(id)?, &b).await?,
        ("POST", ["comments", "reply"]) => {
            let (id, post_id) = write::reply(db, user, &b).await?;
            // The native AdminChanged notification below already invalidates
            // the public cache. Give guest subscribers the new comment ID too.
            s.emit(Event::CommentCreated {
                id,
                post_id,
                approved: true,
            });
            json!({"ok":true})
        }
        ("PUT", ["settings"]) => {
            if b.as_object()
                .is_some_and(|obj| obj.keys().any(|key| !ctx.modules.setting_enabled(key)))
            {
                return Err(Error::not_found());
            }
            write::settings(db, &b).await?
        }
        ("POST", [kind]) => fields::save(db, kind, None, &b).await?,
        ("PUT", [kind, id]) => fields::save(db, kind, Some(id_of(id)?), &b).await?,
        ("PATCH", [kind, id]) => write::patch(db, kind, id_of(id)?, &b).await?,
        ("DELETE", [kind, id]) => write::remove(db, kind, id_of(id)?, user).await?,
        _ => return Err(Error::not_found()),
    };
    if let Some((resource, id)) = committed_change(parts, &b, &v, &ctx.settings) {
        s.emit(Event::AdminChanged { resource, id });
    }
    Ok(Json(v))
}

// 成功写入后只发布资源名与记录 ID。请求体、路径和响应内容都不交给订阅方。
fn committed_change(
    parts: &[&str],
    body: &Value,
    result: &Value,
    settings: &Value,
) -> Option<(&'static str, Option<i32>)> {
    const RESOURCES: &[&str] = &[
        "posts",
        "albums",
        "photos",
        "videos",
        "media",
        "categories",
        "tags",
        "projects",
        "timeline",
        "tool-categories",
        "tools",
        "comments",
        "links",
        "users",
        "socials",
    ];
    match parts {
        ["bulk", "posts"] if num(result, "affected") > 0 => Some(("posts", None)),
        ["bulk", "comments"] if num(result, "affected") > 0 => Some(("comments", None)),
        ["albums", _, "photos"] if num(result, "added") > 0 => Some(("photos", None)),
        ["comments", "reply"] => Some(("comments", None)),
        ["posts", id, "toggle"] => Some(("posts", Some(id_of(id).ok()?))),
        ["settings"] => body
            .as_object()?
            .keys()
            .any(|key| settings.get(key).is_some())
            .then_some(("settings", None)),
        [name] | [name, _] => {
            let resource = RESOURCES
                .iter()
                .copied()
                .find(|resource| resource == name)?;
            let id = match parts.get(1) {
                Some(raw) => id_of(raw).ok()?,
                None => validate::id(&result["id"]).ok()?,
            };
            Some((resource, Some(id)))
        }
        _ => None,
    }
}

fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn num(v: &Value, k: &str) -> i64 {
    v[k].as_i64().unwrap_or(0)
}
fn rows(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn bad(msg: &str) -> Error {
    Error::bad_request(msg)
}
fn conflict(msg: &str) -> Error {
    Error::new(StatusCode::CONFLICT, msg)
}

fn db_error(err: sqlx::Error) -> Error {
    if let Some(e) = err.as_database_error() {
        if e.is_unique_violation() {
            return conflict("名称或 slug 已被占用，请更换");
        }
        if e.is_foreign_key_violation() {
            return bad("关联记录不存在或已被使用");
        }
    }
    err.into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn event_ids_come_from_the_committed_record() {
        let created = json!({"ok":true,"id":7});
        let event =
            |path: &[&str]| committed_change(path, &json!({"id":123}), &created, &Value::Null);
        assert_eq!(event(&["posts"]), Some(("posts", Some(7))));
        assert_eq!(
            event(&["tool-categories"]),
            Some(("tool-categories", Some(7)))
        );
        assert_eq!(event(&["users", "19"]), Some(("users", Some(19))));
        assert_eq!(event(&["posts", "5", "toggle"]), Some(("posts", Some(5))));
        assert_eq!(event(&["comments", "reply"]), Some(("comments", None)));
        assert_eq!(event(&["slug"]), None);
        assert_eq!(event(&["preview"]), None);
        assert_eq!(event(&["unexpected", "19"]), None);
    }

    #[test]
    fn only_nonempty_batches_and_settings_emit() {
        let event = |path: &[&str], body: Value, result: Value| {
            committed_change(path, &body, &result, &json!({"siteName":"blog"}))
        };
        for resource in ["posts", "comments"] {
            let path = ["bulk", resource];
            assert_eq!(event(&path, json!({}), json!({"affected":0})), None);
            assert_eq!(
                event(&path, json!({}), json!({"affected":2})),
                Some((resource, None))
            );
        }
        assert_eq!(
            event(&["albums", "2", "photos"], json!({}), json!({"added":3})),
            Some(("photos", None))
        );
        assert_eq!(
            event(&["settings"], json!({"unknown":true}), json!({})),
            None
        );
        assert_eq!(
            event(&["settings"], json!({"siteName":"new"}), json!({})),
            Some(("settings", None))
        );
    }
}
