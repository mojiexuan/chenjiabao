//! 浏览器表单和 JSON 客户端共用同一套身份、校验、存储逻辑。
mod auth;
mod crypto;
mod forms;
mod mail;
mod me;
mod oss;
mod pages;
mod panels;
mod participation;
mod uploads;

use crate::{AppState, Context, Error, Result};
use axum::{
    Router,
    extract::DefaultBodyLimit,
    http::StatusCode,
    routing::{delete, get, post},
};
use serde_json::Value;

pub use auth::{COOKIE, resolve};
pub use crypto::{decrypt_email, email_hash, encrypt_email};
pub(crate) use me::comments as my_comments;
pub(crate) async fn comments_panel(
    s: &AppState,
    ctx: &Context,
    page: Option<i64>,
    per_page: Option<i64>,
) -> Result<String> {
    let filters = me::Filters {
        page,
        per_page,
        ..Default::default()
    };
    Ok(panels::comments(&me::get_comments(s, ctx, &filters).await?))
}
pub(crate) use mail::notify;
pub use oss::delete_object;
pub(crate) use participation::{apply_link, charge_submission, comment, validate_submission};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/login", get(pages::login).post(pages::login_action))
        .route("/me", get(pages::account).post(me::save))
        .route("/api/auth/session", get(auth::session))
        .route("/api/auth/send-code", post(auth::send_code))
        .route("/api/auth/verify-code", post(auth::verify_code))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/me", get(me::profile).put(me::save))
        .route("/api/me/sessions", get(me::sessions))
        .route("/api/me/sessions/{id}", delete(me::revoke).post(me::revoke))
        .route(
            "/api/me/avatar",
            post(uploads::avatar).layer(DefaultBodyLimit::max(3 << 20)),
        )
        .route(
            "/api/admin/upload",
            post(uploads::media).layer(DefaultBodyLimit::max(52 << 20)),
        )
}

fn user(ctx: &Context) -> Result<&Value> {
    ctx.user
        .as_ref()
        .ok_or_else(|| Error::new(StatusCode::UNAUTHORIZED, "请先登录"))
}

fn user_id(ctx: &Context) -> Result<i32> {
    user(ctx)?["id"]
        .as_i64()
        .and_then(|x| x.try_into().ok())
        .ok_or_else(|| Error::new(StatusCode::UNAUTHORIZED, "请重新登录"))
}

fn limited(message: &str) -> Error {
    Error::new(StatusCode::TOO_MANY_REQUESTS, message)
}
