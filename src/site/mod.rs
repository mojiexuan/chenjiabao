//! Public site. All pages and partial responses use the same server-rendered components.
use crate::{AppState, Context, Error, Result, content, esc, icon};
use axum::{
    Extension, Router,
    extract::{OriginalUri, Path, State},
    response::{Html, Response},
    routing::get,
};
use chrono::{DateTime, FixedOffset, Utc};
use serde_json::{Value as V, json};
use std::fmt::Write;
use url::form_urlencoded;

pub(crate) mod article;
mod cards;
mod catalog;
pub(crate) mod comments;
mod components;
mod gallery;
mod home;
pub(crate) mod hot;
mod info;
mod links;
mod navigation;
mod palette;
mod seo;
pub(crate) mod toolbox;
mod videos;
use components::*;
pub use components::{button, clauses, empty, enso, image, page_header, seal};
pub use navigation::{Navigation, shell, user_menu};
pub use palette::palette;
use seo::Page;

pub(crate) fn listing(ctx: &Context, path: &str, data: &V, body: &str) -> Response {
    let mut page = Page::new(ctx, path, data.text("title"), data.text("description"));
    for item in data["schema"].list() {
        page = page.schema(item.clone());
    }
    page.render(body)
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(home::index))
        .route("/posts", get(catalog::posts))
        .route("/posts/{slug}", get(article::show))
        .route("/tags/{slug}", get(catalog::posts))
        .route("/categories/{slug}", get(catalog::posts))
        .route("/videos", get(videos::index))
        .route("/about", get(info::about))
        .route("/projects", get(info::projects))
        .route("/fragments/search", get(palette::search))
}

pub fn comments_router() -> Router<AppState> {
    Router::new().route("/fragments/comments/{slug}", get(comments::more))
}

pub fn gallery_router() -> Router<AppState> {
    Router::new()
        .route("/gallery", get(gallery::index))
        .route("/gallery/{slug}", get(gallery::album))
}

pub fn links_router() -> Router<AppState> {
    Router::new().route("/links", get(links::index))
}

// Keep string extraction, URL validation and escaping explicit at interpolation boundaries.
trait Fields {
    fn text(&self, key: &str) -> &str;
    fn html(&self, key: &str) -> String {
        esc(self.text(key))
    }
    fn num(&self, key: &str) -> i64;
    fn list(&self) -> &[V];
    fn href(&self, key: &str) -> String {
        external(self.text(key))
    }
    fn fallback<'a>(&'a self, key: &str, otherwise: &'a str) -> &'a str {
        let v = self.text(key);
        if v.is_empty() { otherwise } else { v }
    }
}
impl Fields for V {
    fn text(&self, key: &str) -> &str {
        self[key].as_str().unwrap_or_default()
    }
    fn num(&self, key: &str) -> i64 {
        self[key]
            .as_i64()
            .or_else(|| self.text(key).parse().ok())
            .unwrap_or(0)
    }
    fn list(&self) -> &[V] {
        self.as_array().map(Vec::as_slice).unwrap_or_default()
    }
}
fn external(url: &str) -> String {
    if url.starts_with("https://")
        || url.starts_with("http://")
        || (url.starts_with('/') && !url.starts_with("//") && !url.contains('\\'))
    {
        esc(url)
    } else {
        String::new()
    }
}
fn slug(v: &V) -> String {
    encode(v.text("slug"))
}
pub(crate) fn encode(input: &str) -> String {
    form_urlencoded::byte_serialize(input.as_bytes())
        .collect::<String>()
        .replace('+', "%20")
}
fn param(query: &str, key: &str) -> String {
    form_urlencoded::parse(query.as_bytes())
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.into_owned())
        .unwrap_or_default()
}
fn beijing() -> FixedOffset {
    FixedOffset::east_opt(8 * 3600).unwrap()
}
fn timestamp(input: &str) -> Option<DateTime<FixedOffset>> {
    DateTime::parse_from_rfc3339(input)
        .ok()
        .map(|dt| dt.with_timezone(&beijing()))
}
fn date(input: &str) -> String {
    timestamp(input)
        .map(|dt| dt.format("%Y.%m.%d").to_string())
        .unwrap_or_default()
}
fn thousands(value: i64) -> String {
    let mut s = value.to_string();
    for i in (1..s.len()).rev().skip(2).step_by(3) {
        s.insert(i, ',');
    }
    s
}
fn if_text(text: &str, class: &str) -> String {
    if text.is_empty() {
        String::new()
    } else {
        format!(r#"<p class="{class}">{}</p>"#, esc(text))
    }
}
