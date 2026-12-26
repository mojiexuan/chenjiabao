//! Public JSON endpoints and SSR both read the same values without loopback HTTP.
mod library;
mod posts;
mod settings;
use crate::{AppState, Context, Error, Result, markdown};
use axum::{
    Extension, Json, Router,
    extract::State,
    http::{StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::{get as read, post},
};
pub(crate) use library::rows;
pub use library::{list, search as postgres_search};
pub(crate) use posts::LIVE;
pub use posts::{feed, og_meta, sitemap_posts};
use serde_json::{Value, json};
pub use settings::{SettingsCache, defaults};
use std::{collections::HashMap, sync::Arc};
type Params = HashMap<String, String>;

pub fn router() -> Router<AppState> {
    let mut r = Router::new().route("/api/admin/preview", post(preview));
    for p in [
        "home",
        "settings",
        "projects",
        "socials",
        "videos",
        "timeline",
        "taxonomy",
        "search",
        "posts",
        "posts/{slug}",
        "posts/{slug}/export",
    ] {
        r = r.route(&format!("/api/{p}"), read(api));
    }
    r
}
async fn api(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    uri: Uri,
) -> Result<Response> {
    let data = get(&s, &ctx, uri.path(), uri.query().unwrap_or("")).await?;
    Ok(Json(data.as_ref()).into_response())
}
async fn preview(State(s): State<AppState>, Json(v): Json<Value>) -> Result<Json<Value>> {
    let text = v["content"]
        .as_str()
        .filter(|text| text.len() <= 2_000_000)
        .ok_or_else(|| Error::bad_request("正文为空或超长"))?;
    let rendered = markdown::run(&s, text.to_owned()).await?;
    Ok(Json(json!({"html":rendered.html})))
}
pub async fn socials(s: &AppState) -> Result<Arc<Value>> {
    s.cached("socials".into(), library::list(s, "socials"))
        .await
}

pub(super) fn num(params: &Params, k: &str, def: i64, max: i64) -> Result<i64> {
    match params.get(k) {
        Some(n) => n
            .parse::<i64>()
            .ok()
            .filter(|v| (1..=max).contains(v))
            .ok_or_else(|| Error::bad_request("页码或每页数量不正确")),
        None => Ok(def),
    }
}
pub(super) fn param<'a>(p: &'a Params, k: &str, max: usize) -> Result<&'a str> {
    let text = p.get(k).map_or("", |v| v.trim());
    if text.chars().count() > max {
        return Err(Error::bad_request("参数过长"));
    }
    Ok(text)
}
pub(super) async fn throttle(s: &AppState, c: &Context, name: &str, max: u32) -> Result<()> {
    if !s.allow(&format!("{name}:{}", c.ip), max, 60).await {
        return Err(Error::new(
            StatusCode::TOO_MANY_REQUESTS,
            "请求太频繁了，稍后再试",
        ));
    }
    Ok(())
}

pub(crate) fn checked_slug(slug: &str) -> Result<&str> {
    let slug = slug.trim();
    if slug.is_empty() || slug.chars().count() > 191 {
        return Err(Error::bad_request("链接不正确"));
    }
    Ok(slug)
}

pub(crate) fn params(query: &str) -> Params {
    url::form_urlencoded::parse(query.trim_start_matches('?').as_bytes())
        .into_owned()
        .collect()
}

pub async fn get(s: &AppState, c: &Context, path: &str, query: &str) -> Result<Arc<Value>> {
    let resource = path.strip_prefix("/api/").unwrap_or(path);
    match resource {
        "settings" => {
            let mut data = (*c.settings).clone();
            if let Some(obj) = data.as_object_mut() {
                obj.remove("notifyEmail");
                obj.remove("analyticsScript");
            }
            Ok(Arc::new(data))
        }
        "socials" => socials(s).await,
        "posts" => posts::list(s, c, &params(query)).await,
        "search" => {
            use crate::{
                kernel::Module,
                plugins::business::{Query, aggregate},
            };
            let p = params(query);
            let q = param(&p, "q", 60)?;
            if q.is_empty() {
                return Ok(Arc::new(json!({"posts":[],"videos":[],"albums":[]})));
            }
            throttle(s, c, "search", 40).await?;
            let (result, albums) = tokio::join!(
                s.extensions.search(&s.db, q),
                aggregate::optional(s, Module::Gallery, Query::SearchAlbums(q.to_owned()))
            );
            let mut result = result?;
            if let Some(obj) = result.as_object_mut() {
                obj.insert("albums".into(), albums.unwrap_or_else(|| json!([])));
            }
            Ok(Arc::new(result))
        }
        "home" | "taxonomy" | "videos" | "projects" | "timeline" => {
            s.cached(format!("listing:{resource}"), async {
                match resource {
                    "home" => posts::home(s).await,
                    "taxonomy" => library::taxonomy(s).await,
                    _ => library::list(s, resource).await,
                }
            })
            .await
        }
        _ => {
            let mut parts = resource.split('/');
            let kind = parts.next().unwrap_or("");
            let slug = percent_encoding::percent_decode_str(parts.next().unwrap_or(""))
                .decode_utf8()
                .map_err(|_| Error::bad_request("链接不正确"))?;
            let slug = checked_slug(&slug)?;
            match (kind, parts.next()) {
                ("posts", None) => posts::detail(s, c, slug).await,
                ("posts", Some("export")) => posts::export(s, c, slug).await.map(Arc::new),
                _ => Err(Error::not_found()),
            }
        }
    }
}
