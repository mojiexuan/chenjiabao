use crate::{Context, esc, icon, site};
use chrono::{DateTime, FixedOffset};
use serde_json::Value;
use std::fmt::Write;

pub fn date(value: &Value, fmt: &str) -> String {
    DateTime::parse_from_rfc3339(value.as_str().unwrap_or_default())
        .ok()
        .map(|dt| {
            dt.with_timezone(&FixedOffset::east_opt(8 * 3600).unwrap())
                .format(fmt)
                .to_string()
        })
        .unwrap_or_default()
}

fn client(ua: &str) -> (String, &'static str) {
    let browser = [
        ("Edg/", "Edge"),
        ("OPR/", "Opera"),
        ("Opera", "Opera"),
        ("Firefox/", "Firefox"),
        ("Chrome/", "Chrome"),
        ("Safari/", "Safari"),
        ("curl/", "curl"),
    ];
    let systems = [
        ("Windows", "Windows"),
        ("iPhone", "iOS"),
        ("iPad", "iOS"),
        ("iPod", "iOS"),
        ("Android", "Android"),
        ("Mac OS X", "macOS"),
        ("Macintosh", "macOS"),
        ("Linux", "Linux"),
    ];
    let label = [browser.as_slice(), systems.as_slice()]
        .iter()
        .filter_map(|table| {
            table
                .iter()
                .find(|(token, _)| ua.contains(token))
                .map(|(_, name)| *name)
        })
        .collect::<Vec<_>>()
        .join(" · ");
    let symbol = if ua.contains("iPhone")
        || ua.contains("iPod")
        || ua.contains("Android") && ua.contains("Mobile")
    {
        "smartphone"
    } else if ua.contains("iPad") || ua.contains("Tablet") || ua.contains("Android") {
        "tablet"
    } else if ua.is_empty() {
        "circle-help"
    } else {
        "monitor"
    };
    (
        if label.is_empty() {
            "未知设备".to_owned()
        } else {
            label
        },
        symbol,
    )
}

pub fn devices(ctx: &Context, list: &[Value]) -> String {
    let others = list.iter().filter(|x| x["current"] != true).count();
    let hint = if others == 0 {
        "目前只有当前设备处于登录状态。".to_owned()
    } else {
        format!("除当前设备外还有 {others} 处登录中，可以单独下线。")
    };
    let mut html = format!(
        r#"<section><div class="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div><h2 class="font-serif text-2xl">登录设备</h2><p class="mt-2 text-sm text-muted">{hint}</p></div>
        <a href="/me?tab=devices" class="capsule capsule--xs border border-[var(--line-strong)] text-xs text-muted transition-colors hover:border-[var(--fg)] hover:text-body">{} 刷新</a>
        </div><ul class="ledger">"#,
        icon("refresh-cw", "size-3.5")
    );
    for session in list {
        let current = session["current"] == true;
        let (name, symbol) = client(session["userAgent"].as_str().unwrap_or_default());
        let label = if current {
            r#"<span class="status status-ok">当前设备</span>"#
        } else {
            ""
        };
        let control = if current {
            r#"<span class="w-[3.25rem] shrink-0 text-center text-xs text-faint" aria-hidden="true">—</span>"#.to_owned()
        } else {
            format!(
                r#"<form action="/api/me/sessions/{}" method="post">
            <input type="hidden" name="_csrf" value="{}">
            <button class="capsule capsule--xs border border-[var(--line-strong)] text-xs text-muted transition-colors hover:border-[var(--danger)] hover:text-[var(--danger)] disabled:opacity-50">下线</button></form>"#,
                session["id"].as_i64().unwrap_or(0),
                esc(&ctx.csrf)
            )
        };
        let _ = write!(
            html,
            r#"<li class="flex items-center gap-4 py-4">
            <span class="grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-muted">{}</span>
            <div class="min-w-0 flex-1"><p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
            <span class="truncate">{name}</span>{label}</p><p class="mt-1 flex flex-wrap gap-x-4 font-mono text-xs text-faint">
            <span>最近活动 {}</span><span class="meta-sep">{} 到期</span></p></div>{control}</li>"#,
            icon(symbol, "size-[18px]"),
            date(&session["lastSeenAt"], "%-m-%-d %H:%M"),
            date(&session["expiresAt"], "%-m-%-d")
        );
    }
    html.push_str("</ul></section>");
    html
}

pub fn comments(data: &Value) -> String {
    let list = data["items"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    if list.is_empty() {
        return site::empty(
            "message-square-dashed",
            "还没有评论",
            "在任意文章下留言后，这里会显示你的评论记录。",
        );
    }
    let mut html = format!(
        r#"<p class="eyebrow mb-4">共 {:02} 条</p><ul class="ledger">"#,
        data["total"].as_i64().unwrap_or(0)
    );
    for comment in list {
        let (class, status) = match comment["status"].as_str() {
            Some("approved") => ("status-ok", "已显示"),
            Some("pending") => ("status-wait", "待审核"),
            _ => ("status-bad", "未通过"),
        };
        let draft = if comment["postStatus"] == "draft" {
            r#"<span class="status status-wait !font-sans !tracking-normal">这篇文章已转为草稿，评论暂时看不到</span>"#
        } else {
            ""
        };
        let field = |key: &str| esc(comment[key].as_str().unwrap_or_default());
        let _ = write!(
            html,
            r#"<li class="py-6"><div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href="/posts/{}#comments" class="min-w-0 flex-1 truncate font-serif text-lg transition-colors hover:text-accent">{}</a>
            <span class="status {class}">{status}</span></div>
            <p class="selectable max-w-[42rem] whitespace-pre-wrap text-[15px] leading-[1.85] text-muted">{}</p>
            <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-faint"><time class="font-mono">{}</time>{draft}</div></li>"#,
            field("postSlug"),
            field("postTitle"),
            field("content"),
            date(&comment["createdAt"], "%Y-%m-%d %H:%M")
        );
    }
    html.push_str("</ul>");
    let page = data["page"].as_i64().unwrap_or(1);
    let pages = data["totalPages"].as_i64().unwrap_or(1);
    if pages > 1 {
        let link = |p: i64, caption: String| {
            let attr = if (1..=pages).contains(&p) {
                format!(r#"href="/me?tab=comments&amp;page={p}""#)
            } else {
                r#"aria-disabled="true""#.to_owned()
            };
            format!(
                r#"<a {attr} class="capsule capsule--sm text-sm text-muted transition-colors hover:text-body aria-disabled:pointer-events-none aria-disabled:opacity-30">{caption}</a>"#
            )
        };
        let prev = link(page - 1, format!("{} 上一页", icon("arrow-left", "size-4")));
        let next = link(
            page + 1,
            format!("下一页 {}", icon("arrow-right", "size-4")),
        );
        let _ = write!(
            html,
            r#"<nav aria-label="评论翻页" class="mt-10 flex items-center justify-between gap-4 border-t border-hairline pt-5">
            {prev}<span class="font-mono text-xs text-faint tabular-nums">{page:02} / {pages:02}</span>{next}</nav>"#
        );
    }
    html
}
