use super::{auth, forms, me, panels};
use crate::{AppState, Context, Error, Result, icon, layout, site};
use askama::Template;
use axum::{
    Extension,
    body::Bytes,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Redirect, Response},
};
use serde::Deserialize;
use serde_json::Value;
use std::fmt::Write;

const PRIVATE: &str = r#"<meta name="robots" content="noindex, nofollow">"#;

#[derive(Deserialize)]
pub struct LoginQuery {
    #[serde(default, alias = "redirect")]
    from: String,
}

#[derive(Template)]
#[template(path = "account/login.html")]
struct Login<'a> {
    comments: bool,
    verify: bool,
    site: &'a str,
    enso: &'static str,
    slogan: String,
    csrf: &'a str,
    email: &'a str,
    from: &'a str,
    from_query: String,
    symbol: String,
    spinner: String,
    button: String,
    has_error: bool,
    error: &'a str,
    cooldown: u32,
}

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_default()
}

fn sign_in(
    ctx: &Context,
    from: &str,
    email: &str,
    verify: bool,
    err: Option<Error>,
) -> Result<Response> {
    let site = text(&ctx.settings, "siteName");
    let desc = text(&ctx.settings, "siteDescription");
    let from = forms::from_path(from);
    let body = Login {
        comments: ctx.modules.comments(),
        verify,
        site,
        from,
        email,
        from_query: url::form_urlencoded::byte_serialize(from.as_bytes()).collect(),
        enso: site::enso(),
        slogan: site::clauses(if desc.is_empty() { site } else { desc }),
        csrf: &ctx.csrf,
        symbol: icon(if verify { "log-in" } else { "mail" }, "size-4"),
        spinner: icon("loader-2", "size-4 animate-spin"),
        button: site::button(true, true),
        has_error: err.is_some(),
        error: err.as_ref().map(|e| e.message.as_str()).unwrap_or_default(),
        cooldown: if verify && err.is_none() { 60 } else { 0 },
    }
    .render()
    .map_err(|_| Error::internal())?;
    let mut page = layout(
        ctx,
        &format!("登录 · {site}"),
        PRIVATE,
        &body,
        crate::Layout::Account,
    );
    if let Some(error) = err {
        *page.status_mut() = error.status;
    }
    Ok(page)
}

pub async fn login(
    Extension(ctx): Extension<Context>,
    Query(query): Query<LoginQuery>,
) -> Result<Response> {
    let target = forms::from_path(&query.from);
    if ctx.user.is_some() {
        let path = target.split(['?', '#']).next().unwrap_or("");
        return Ok(Redirect::to(if path == "/login" { "/" } else { target }).into_response());
    }
    sign_in(&ctx, target, "", false, None)
}

pub async fn login_action(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    headers: HeaderMap,
    bytes: Bytes,
) -> Result<Response> {
    let data = forms::parse(&headers, &bytes)?;
    let from = forms::from_path(text(&data, "from"));
    let email = match forms::email(&data, "email") {
        Ok(v) => v,
        Err(err) => return sign_in(&ctx, from, "", false, Some(err)),
    };
    match text(&data, "action") {
        "send" | "resend" => {
            let error = auth::deliver(&s, &ctx, &email).await.err();
            let next = error.is_none()
                || data["action"] == "resend"
                || error.as_ref().is_some_and(|e| {
                    e.status == StatusCode::TOO_MANY_REQUESTS && e.message.contains("已发送")
                });
            sign_in(&ctx, from, &email, next, error)
        }
        "verify" => match auth::verify(&s, &ctx, &headers, &data, Some(from)).await {
            Ok(page) => Ok(page),
            Err(err) => sign_in(&ctx, from, &email, true, Some(err)),
        },
        _ => Err(Error::bad_request("无效的登录操作")),
    }
}

#[derive(Template)]
#[template(path = "account/profile.html")]
struct Profile<'a> {
    comments: bool,
    csrf: &'a str,
    name: &'a str,
    email: &'a str,
    bio: &'a str,
    avatar: &'a str,
    has_avatar: bool,
    created: String,
    last_login: String,
    has_login: bool,
    admin: bool,
    saved: bool,
    button: String,
    save_icon: String,
    user_icon: String,
    camera_icon: String,
    spinner: String,
}

fn profile(ctx: &Context, v: &Value, saved: bool) -> Result<String> {
    let raw = text(v, "avatar");
    let avatar = if raw.starts_with("https://") || raw.starts_with("http://") {
        raw
    } else {
        ""
    };
    Profile {
        comments: ctx.modules.comments(),
        csrf: &ctx.csrf,
        name: text(v, "name"),
        email: text(v, "email"),
        bio: text(v, "bio"),
        avatar,
        has_avatar: !avatar.is_empty(),
        created: panels::date(&v["createdAt"], "%Y 年 %-m 月 %-d 日"),
        last_login: panels::date(&v["lastLoginAt"], "%Y-%m-%d %H:%M"),
        has_login: v["lastLoginAt"].is_string(),
        admin: v["role"] == "super_admin",
        saved,
        button: site::button(true, false),
        save_icon: icon("save", "size-4"),
        user_icon: icon("user", "size-7 text-faint"),
        camera_icon: icon("camera", "size-5 text-[var(--bg)]"),
        spinner: icon("loader-2", "size-5 text-[var(--bg)] animate-spin"),
    }
    .render()
    .map_err(|_| Error::internal())
}

pub async fn account(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    Query(query): Query<me::Filters>,
) -> Result<Response> {
    if ctx.user.is_none() {
        return Ok(Redirect::to("/login?from=%2Fme").into_response());
    }
    let (active, panel) = match query.tab.as_str() {
        "comments" if !ctx.modules.comments() => return Err(Error::not_found()),
        "comments" => (
            "comments",
            crate::plugins::business::my_comments(&s, &ctx, query.page, query.per_page).await?,
        ),
        "devices" => (
            "devices",
            panels::devices(&ctx, &me::get_sessions(&s, &ctx).await?),
        ),
        _ => (
            "profile",
            profile(
                &ctx,
                &me::get_profile(&s, &ctx).await?,
                query.saved.as_deref() == Some("1"),
            )?,
        ),
    };
    let mut tabs = String::new();
    let labels = [
        ("profile", "我的资料"),
        ("comments", "我的评论"),
        ("devices", "登录设备"),
    ];
    for (i, (id, label)) in labels
        .into_iter()
        .filter(|(id, _)| *id != "comments" || ctx.modules.comments())
        .enumerate()
    {
        let current = id == active;
        let (style, dot) = if current {
            (
                "max-md:bg-[var(--fg)] max-md:text-[var(--bg)] md:text-[var(--fg)]",
                "scale-100",
            )
        } else {
            (
                "text-muted hover:text-[var(--fg)] max-md:hover:bg-subtle",
                "scale-0",
            )
        };
        let _ = write!(
            tabs,
            r#"<li class="shrink-0"><a href="/me?tab={id}" aria-current="{current}"
            class="flex w-full items-center gap-3 text-left text-sm transition-colors duration-300 max-md:h-9 max-md:rounded-full max-md:px-4 md:border-b md:border-[var(--line)] md:py-4 md:text-[15px] {style}">
            <span class="index-num max-md:hidden">{:02}</span><span class="md:flex-1">{label}</span>
            <span class="size-1.5 rounded-full bg-accent transition-transform duration-500 ease-[var(--ease-out-expo)] max-md:hidden {dot}" aria-hidden="true"></span></a></li>"#,
            i + 1
        );
    }
    let header = site::page_header(
        "账户 / Account",
        "个人中心",
        "管理你的昵称、头像、简介，以及登录设备。",
        "",
    );
    let html = format!(
        r#"{header}<div class="container-page pb-24 md:pb-32">
        <div class="grid grid-cols-1 gap-x-8 gap-y-10 md:grid-cols-12">
        <nav aria-label="个人中心分区" class="md:col-span-3">
        <ul class="flex gap-1 overflow-x-auto md:sticky md:top-[calc(var(--header-h)+2rem)] md:mx-0 md:flex-col md:gap-0">{tabs}</ul></nav>
        <div class="min-w-0 md:col-span-9 lg:col-span-8">{panel}</div></div></div>"#
    );
    let title = format!("个人中心 · {}", text(&ctx.settings, "siteName"));
    Ok(layout(
        &ctx,
        &title,
        PRIVATE,
        &site::shell(&ctx, "/me", &html),
        if active == "profile" {
            crate::Layout::Account
        } else {
            crate::Layout::Site
        },
    ))
}
