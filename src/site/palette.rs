use super::*;
use crate::kernel::Modules;
use std::borrow::Cow;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Audience {
    Guest,
    Member,
    Admin,
}

fn audience(ctx: &Context) -> Audience {
    match ctx.user.as_ref() {
        Some(user) if user.text("role") == "super_admin" => Audience::Admin,
        Some(_) => Audience::Member,
        None => Audience::Guest,
    }
}

// Empty palettes contain only fixed navigation, actions and icons. Build the
// three variants once. The guest's return path is supplied for each request.
pub(super) struct Panels {
    guest: String,
    member: String,
    admin: String,
}

impl Panels {
    pub(super) fn new(modules: Modules) -> Self {
        Self {
            guest: panel(modules, Audience::Guest),
            member: panel(modules, Audience::Member),
            admin: panel(modules, Audience::Admin),
        }
    }
}

// This marker is only used inside our own static markup. A real return path
// is always URL-encoded and cannot inject an HTML attribute.
const RETURN_PATH: &str = "\0";

pub fn palette<'a>(ctx: &'a Context, path: &str) -> Cow<'a, str> {
    let panels = &ctx.navigation.panels;
    match audience(ctx) {
        Audience::Guest => Cow::Owned(panels.guest.replacen(
            RETURN_PATH,
            &navigation::login_target(ctx.modules, path),
            1,
        )),
        Audience::Member => Cow::Borrowed(&panels.member),
        Audience::Admin => Cow::Borrowed(&panels.admin),
    }
}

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

fn results(modules: Modules, role: Audience, target: &str, term: &str, data: &V) -> String {
    let mut i = 0;
    let mut html = String::new();
    for (kind, label, prefix, symbol) in [
        ("posts", "文章", "/posts/", "file-text"),
        ("videos", "视频", "/videos", "video"),
        ("albums", "影像", "/gallery/", "image"),
    ] {
        // A custom search provider may still return albums when the gallery is unmounted.
        if kind == "albums" && !modules.gallery() {
            continue;
        }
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
    for (link, label) in std::iter::once(("/", "首页")).chain(navigation::items(modules)) {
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
    let admin = role == Audience::Admin;
    if admin {
        let mut admin_items = String::new();
        for (link, label, key) in crate::admin::nav_items(modules) {
            // Keep the initial command list short. These pages also have sidebar links.
            if q.is_empty() && (link.starts_with("/admin/plugins") || link == "/admin/themes") {
                continue;
            }
            let packages = link == "/admin/plugins/packages";
            if matches(label)
                || matches(link)
                || packages
                    && [
                        "第三方插件包",
                        "插件安装",
                        "安装插件",
                        "安装第三方插件",
                        "上传插件",
                        "WebAssembly",
                        "Wasm",
                    ]
                    .iter()
                    .any(|s| matches(s))
            {
                let detail = if packages {
                    "上传、安装与升级插件包"
                } else {
                    ""
                };
                admin_items += &option(&mut i, link, label, key, detail);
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
    let login;
    if role != Audience::Guest {
        actions.push(("/me", "个人中心", "user"));
    } else {
        login = format!("/login?from={target}");
        actions.push((&login, "登录 / 注册", "log-in"));
    }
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

fn panel(modules: Modules, role: Audience) -> String {
    let placeholder = if modules.gallery() {
        "搜索文章、视频、影像，或跳转页面…"
    } else {
        "搜索文章、视频，或跳转页面…"
    };
    format!(
        r#"<dialog aria-label="命令面板" id="command" class="site-dialog fixed mx-auto mt-[12vh] w-full max-w-xl overflow-hidden rounded-[var(--radius-panel)] border border-[var(--line-strong)] bg-page text-body backdrop:bg-[var(--fg)]/30 backdrop:backdrop-blur-sm">
<div class="flex items-center gap-3 border-b border-[var(--line-strong)] px-5">{}<input role="combobox" aria-label="搜索" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant="cmdk-item-0" maxlength="60" autocomplete="off" placeholder="{placeholder}" class="h-16 min-w-0 flex-1 bg-transparent font-serif text-lg outline-none placeholder:font-sans placeholder:text-sm placeholder:text-faint">
<button data-close class="hidden shrink-0 rounded-full border border-[var(--line-strong)] px-2 py-0.5 font-mono text-[10px] text-faint sm:block">ESC</button></div>
<div id="cmdk-list" role="listbox" class="max-h-[52vh] overflow-y-auto p-2">{}</div>
<div class="flex items-center gap-5 border-t border-hairline px-5 py-3 font-mono text-xs text-faint"><span class="flex items-center gap-1">{}{}选择</span><span class="flex items-center gap-1">{}打开</span></div></dialog>"#,
        icon("search", "size-4 shrink-0 text-faint"),
        results(modules, role, RETURN_PATH, "", &V::Null),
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
    let target = navigation::login_target(ctx.modules, path);
    Ok(Html(results(
        ctx.modules,
        audience(&ctx),
        &target,
        term.trim(),
        &data,
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_pages_appear_once_in_admin_search_only() {
        let search = |role, term| results(Modules::default(), role, "/", term, &V::Null);
        for (path, terms) in [
            ("/admin/plugins", &["插件", "plugins"][..]),
            (
                "/admin/plugins/packages",
                &[
                    "插件",
                    "包",
                    "插件安装",
                    "安装插件",
                    "安装第三方插件",
                    "wasm",
                    "第三方插件",
                ],
            ),
            ("/admin/plugins/monitor", &["运行监控", "monitor"]),
            ("/admin/themes", &["主题管理", "themes"]),
        ] {
            let href = format!(r#"href="{path}""#);
            assert!(!search(Audience::Admin, "").contains(&href));
            for term in terms {
                assert_eq!(search(Audience::Admin, term).matches(&href).count(), 1);
                assert!(!search(Audience::Member, term).contains(&href));
                assert!(!search(Audience::Guest, term).contains(&href));
            }
        }
    }

    #[test]
    fn precomputed_panels_separate_roles_and_omit_disabled_modules() {
        let panels = Panels::new(Modules::default());
        assert_eq!(panels.guest.matches(RETURN_PATH).count(), 1);
        assert!(panels.member.contains("个人中心"));
        assert!(panels.admin.contains("/admin/posts"));
        assert!(!panels.guest.contains("/admin"));
        assert!(!panels.member.contains("/admin"));
        for panel in [&panels.guest, &panels.member, &panels.admin] {
            assert!(panel.contains("/videos"));
            for hidden in ["/gallery", "/links", "/comments", "/albums", "/toolbox"] {
                assert!(!panel.contains(hidden));
            }
        }
    }
}
