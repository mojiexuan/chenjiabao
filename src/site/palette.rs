use super::*;
use navigation::NAV;

fn option(index: &mut usize, link: &str, label: &str, symbol: &str, sub: &str) -> String {
    let i = *index;
    *index += 1;
    let url = if link.is_empty() {
        String::from(r#"data-switch-theme"#)
    } else {
        format!(r#"href="{}""#, esc(link))
    };
    let element = if link.is_empty() { "button" } else { "a" };
    let detail = if sub.is_empty() {
        String::new()
    } else {
        format!(
            r#"<span class="mt-0.5 block truncate text-xs text-faint">{}</span>"#,
            esc(sub)
        )
    };
    format!(
        r#"<{element} {url} role="option" aria-selected="{}" id="cmdk-item-{i}" class="flex w-full items-center gap-3 rounded-[var(--radius-media)] px-3 py-2.5 text-left text-muted transition-colors hover:bg-subtle/60">
{}<span class="min-w-0 flex-1"><span class="block truncate text-sm">{}</span>{detail}</span>{}</{element}>"#,
        i == 0,
        icon(symbol, "size-4 shrink-0 text-faint"),
        esc(label),
        icon(
            "corner-down-left",
            "cmdk-enter size-3.5 shrink-0 text-faint"
        )
    )
}
fn group(name: &str, items: &str) -> String {
    if items.is_empty() {
        String::new()
    } else {
        format!(r#"<div><p class="eyebrow px-3 pb-1.5 pt-3">{name}</p>{items}</div>"#)
    }
}

fn results(ctx: &Context, path: &str, term: &str, data: &V) -> String {
    let mut i = 0;
    let mut html = String::new();
    for (kind, label, prefix, symbol) in [
        ("posts", "文章", "/posts/", "file-text"),
        ("videos", "视频", "/videos", "video"),
        ("albums", "影像", "/gallery/", "image"),
    ] {
        let mut list = String::new();
        for entry in data[kind].list() {
            let url = if kind == "videos" {
                String::from(prefix)
            } else {
                format!("{prefix}{}", slug(entry))
            };
            list += &option(
                &mut i,
                &url,
                entry.text("title"),
                symbol,
                entry.text("excerpt"),
            );
        }
        html += &group(label, &list);
    }
    let q = term.to_lowercase();
    let matches = |label: &str| label.to_lowercase().contains(&q);
    let mut nav = String::new();
    for (link, label) in std::iter::once(("/", "首页")).chain(NAV) {
        if matches(label) {
            nav += &option(
                &mut i,
                link,
                label,
                if link == "/" { "home" } else { "arrow-right" },
                "",
            );
        }
    }
    html += &group("前往", &nav);
    let admin = ctx
        .user
        .as_ref()
        .is_some_and(|user| user.text("role") == "super_admin");
    if admin {
        let mut admin_items = String::new();
        for (link, label, key) in crate::admin::nav_items() {
            if matches(label) || matches(link) {
                admin_items += &option(&mut i, link, label, key, "");
            }
        }
        html += &group("后台", &admin_items);
    }
    let mut actions = vec![
        ("", "切换深浅色", "sun-moon"),
        ("/rss.xml", "订阅 RSS", "rss"),
    ];
    if admin {
        actions.push(("/admin", "进入管理后台", "layout-dashboard"));
    }
    let login = format!("/login?from={}", encode(path));
    actions.push(if ctx.user.is_some() {
        ("/me", "个人中心", "user")
    } else {
        (&login, "登录 / 注册", "log-in")
    });
    let mut list = String::new();
    for (link, label, key) in actions {
        if matches(label) {
            list += &option(&mut i, link, label, key, "");
        }
    }
    html += &group("操作", &list);
    if html.is_empty() {
        return format!(
            r#"<p class="px-4 py-14 text-center text-sm text-muted">没有匹配「{}」的结果</p>"#,
            esc(term)
        );
    }
    html
}

pub fn palette(ctx: &Context, path: &str) -> String {
    format!(
        r#"<dialog aria-label="命令面板" id="command" class="site-dialog fixed mx-auto mt-[12vh] w-full max-w-xl overflow-hidden rounded-[var(--radius-panel)] border border-[var(--line-strong)] bg-page text-body backdrop:bg-[var(--fg)]/30 backdrop:backdrop-blur-sm">
<div class="flex items-center gap-3 border-b border-[var(--line-strong)] px-5">{}<input role="combobox" aria-label="搜索" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant="cmdk-item-0" maxlength="60" autocomplete="off" placeholder="搜索文章、视频、影像，或跳转页面…" class="h-16 min-w-0 flex-1 bg-transparent font-serif text-lg outline-none placeholder:font-sans placeholder:text-sm placeholder:text-faint">
<button data-close class="hidden shrink-0 rounded-full border border-[var(--line-strong)] px-2 py-0.5 font-mono text-[10px] text-faint sm:block">ESC</button></div>
<div id="cmdk-list" role="listbox" class="max-h-[52vh] overflow-y-auto p-2">{}</div>
<div class="flex items-center gap-5 border-t border-hairline px-5 py-3 font-mono text-xs text-faint"><span class="flex items-center gap-1">{}{}选择</span><span class="flex items-center gap-1">{}打开</span></div></dialog>"#,
        icon("search", "size-4 shrink-0 text-faint"),
        results(ctx, path, "", &V::Null),
        icon("arrow-up", "size-3"),
        icon("arrow-down", "size-3"),
        icon("corner-down-left", "size-3")
    )
}

pub async fn search(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
    OriginalUri(uri): OriginalUri,
) -> Result<Html<String>> {
    let query = uri.query().unwrap_or_default();
    let term = param(query, "q");
    let from = param(query, "from");
    let path = if from.starts_with('/') && !from.starts_with("//") && !from.contains('\\') {
        &from
    } else {
        "/"
    };
    let data = if term.trim().is_empty() {
        std::sync::Arc::new(V::Null)
    } else {
        content::get(&state, &ctx, "/api/search", &format!("q={}", encode(&term))).await?
    };
    Ok(Html(results(&ctx, path, term.trim(), &data)))
}
