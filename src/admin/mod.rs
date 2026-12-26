use axum::{
    Extension, Json, Router,
    extract::{OriginalUri, Path, Query, State},
    http::{Method, StatusCode},
    response::Response,
    routing::{any, get},
};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::collections::HashMap;

use crate::{AppState, Context, Error, Result, esc, icon, layout};

mod dashboard;
mod editor;
mod fields;
mod forms;
mod gallery;
mod lists;
mod pages;
mod posts;
mod read;
mod settings;
mod shell;
mod toolbox;
mod ui;
mod validate;
mod write;

pub use shell::nav_items;
type Params = HashMap<String, String>;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/admin", get(page))
        .route("/admin/", get(page))
        .route("/admin/{*path}", get(page))
        .route("/api/admin/{*path}", any(api))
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
    let path = uri.path().trim_end_matches('/');
    let route = path
        .strip_prefix("/admin")
        .unwrap_or_default()
        .trim_start_matches('/');
    let (kind, sub) = route.split_once('/').unwrap_or((route, ""));
    let info = shell::menu(path).ok_or_else(Error::not_found)?;
    let ((body, title), counts) = tokio::try_join!(
        pages::render(&s.db, &ctx, kind, sub, &q, info.1),
        read::badges(&s.db)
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
    Ok(layout(
        &ctx,
        &format!("{} · 管理后台 · {}", title, text(&ctx.settings, "siteName")),
        r#"<meta name="robots" content="noindex,nofollow">"#,
        &full,
        true,
    ))
}

async fn api(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    Path(path): Path<String>,
    Query(query): Query<Params>,
    method: Method,
    body: axum::body::Bytes,
) -> Result<Json<Value>> {
    let user = ensure_admin(&ctx)?;
    let parts: Vec<_> = path.trim_end_matches('/').split('/').collect();
    let parts = parts.as_slice();
    let db = &s.db;
    if method == Method::GET || method == Method::HEAD {
        let data = match parts {
            ["dashboard"] => dashboard::data(db).await?,
            ["settings"] => ctx.settings.clone(),
            ["posts" | "comments" | "media" | "users"] => read::paged(db, parts[0], &query).await?,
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
        ("POST", ["comments", "reply"]) => write::reply(db, user, &b).await?,
        ("PUT", ["settings"]) => write::settings(db, &b).await?,
        ("POST", [kind]) => fields::save(db, kind, None, &b).await?,
        ("PUT", [kind, id]) => fields::save(db, kind, Some(id_of(id)?), &b).await?,
        ("PATCH", [kind, id]) => write::patch(db, kind, id_of(id)?, &b).await?,
        ("DELETE", [kind, id]) => write::remove(db, kind, id_of(id)?, user).await?,
        _ => return Err(Error::not_found()),
    };
    Ok(Json(v))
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
