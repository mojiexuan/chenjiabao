use crate::{Context, assets, site};
use askama::Template;
use axum::{
    http::StatusCode,
    response::{Html, IntoResponse, Response},
};
use std::{collections::HashMap, sync::LazyLock};

pub fn esc(text: &str) -> String {
    let escaped = html_escape::encode_double_quoted_attribute(text);
    if escaped.contains('\'') {
        escaped.replace('\'', "&#39;")
    } else {
        escaped.into_owned()
    }
}

static ICONS: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/icons.json")))
        .expect("Lucide icons")
});

pub fn icon(name: &str, classes: &str) -> String {
    let key = name.trim_start_matches("lucide:");
    let body = ICONS
        .get(key)
        .or_else(|| ICONS.get("circle"))
        .map(String::as_str)
        .unwrap_or_default();
    format!(
        r#"<svg aria-hidden="true" class="icon inline-block shrink-0 {}" width="1em" height="1em" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">{body}</svg>"#,
        esc(classes)
    )
}

#[derive(Template)]
#[template(path = "document.html")]
struct Document<'a> {
    theme: &'static str,
    theme_sheet: &'static str,
    pack: Option<&'a crate::themes::Pack>,
    title: &'a str,
    head: &'a str,
    body: &'a str,
    admin: bool,
    account: bool,
    nonce: &'a str,
    csrf: &'a str,
    version: &'a str,
    analytics: String,
}
#[derive(PartialEq, Eq)]
pub enum Layout {
    Site,
    Account,
    Admin,
    AdminError,
}

pub fn layout(ctx: &Context, title: &str, head: &str, body: &str, kind: Layout) -> Response {
    match document(ctx, title, head, body, kind) {
        Ok(html) => Html(html).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

pub(crate) fn document(
    ctx: &Context,
    title: &str,
    head: &str,
    body: &str,
    kind: Layout,
) -> crate::Result<String> {
    let admin = kind == Layout::Admin;
    let analytics = if admin || kind == Layout::AdminError {
        String::new()
    } else {
        ctx.settings["analyticsScript"]
            .as_str()
            .unwrap_or("")
            .replace("<script", &format!(r#"<script nonce="{}""#, ctx.nonce))
    };
    let theme = if admin || kind == Layout::AdminError {
        crate::themes::default_theme()
    } else {
        ctx.theme
    };
    let html = Document {
        theme: theme.attr(theme.id),
        theme_sheet: theme.sheet,
        pack: if admin || kind == Layout::AdminError {
            None
        } else {
            ctx.theme_pack.as_deref()
        },
        title,
        head,
        body,
        admin,
        account: kind == Layout::Account,
        nonce: &ctx.nonce,
        csrf: &ctx.csrf,
        version: assets::VERSION,
        analytics,
    };
    html.render().map_err(|_| crate::Error::internal())
}
pub fn error(ctx: &Context, path: &str, status: StatusCode) -> Response {
    let (title, detail) = match status {
        StatusCode::NOT_FOUND => (
            "这一页，没有写下来",
            "可能是链接写错了，也可能是内容已经被我删掉了。",
        ),
        StatusCode::FORBIDDEN => ("无法访问", "请确认登录状态和访问权限。"),
        StatusCode::BAD_REQUEST => ("请求参数不正确", "请检查地址或输入后重试。"),
        _ => (
            "页面加载失败",
            "可能是网络问题，也可能是我代码没写好。刷新试试？",
        ),
    };
    let body = format!(
        r#"<main class="container-page grid min-h-[calc(100dvh-var(--header-h))] items-center py-16"><div class="grid items-center gap-12 md:grid-cols-12">
        <div class="relative mx-auto aspect-square w-[min(80vw,26rem)] md:col-span-5 md:w-full">{}
        <span class="absolute inset-0 grid place-items-center font-serif text-[clamp(4rem,10vw,7rem)]">{}</span></div>
        <div class="md:col-span-6 md:col-start-7"><p class="eyebrow">Error / {}</p>
        <h1 class="mt-5 text-display-sm">{title}</h1><p class="mt-6 text-lg text-muted">{detail}</p>
        <a class="mt-10 capsule inline-flex bg-[var(--fg)] text-[var(--bg)] px-6 py-3" href="/">回到首页</a>
        </div></div></main>"#,
        site::enso(),
        status.as_u16(),
        status.canonical_reason().unwrap_or("Error")
    );
    let mut response = layout(
        ctx,
        title,
        r#"<meta name="robots" content="noindex,nofollow">"#,
        &site::shell(ctx, path, &body),
        if path == "/admin" || path.starts_with("/admin/") {
            Layout::AdminError
        } else {
            Layout::Site
        },
    );
    *response.status_mut() = status;
    response
}
