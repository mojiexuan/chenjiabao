use super::*;
use crate::kernel::Modules;

// Desktop, mobile, footer and the command palette share the same ordered links.
pub(super) fn items(modules: Modules) -> impl Iterator<Item = (&'static str, &'static str)> {
    [
        Some(("/posts", "文章")),
        Some(("/projects", "项目")),
        Some(("/videos", "视频")),
        modules.gallery().then_some(("/gallery", "影像")),
        modules.links().then_some(("/links", "友链")),
        Some(("/about", "关于")),
    ]
    .into_iter()
    .flatten()
}

// The error page also uses the site shell. A bookmark for a disabled page
// should not send a visitor back to that page after signing in.
pub(super) fn login_target(modules: Modules, path: &str) -> String {
    let mut parts = path.trim_start_matches('/').split(['/', '?', '#']);
    let enabled = match parts.next() {
        Some("gallery") => modules.gallery(),
        Some("links") => modules.links(),
        Some("admin") => modules.admin_enabled(parts.next().unwrap_or_default()),
        _ => true,
    };
    encode(if enabled { path } else { "/" })
}

// One immutable set per application instance. Only plugin configuration and
// static labels go in here. Account links and CSRF fields stay request-local.
pub struct Navigation {
    menus: Vec<(&'static str, Menu)>,
    home: Menu,
    pub(super) panels: palette::Panels,
}

impl Navigation {
    pub fn new(modules: Modules) -> Self {
        Self {
            menus: items(modules)
                .map(|(to, _)| (to, menu(modules, to)))
                .collect(),
            home: menu(modules, ""),
            panels: palette::Panels::new(modules),
        }
    }

    fn lookup(&self, path: &str) -> &Menu {
        self.menus
            .iter()
            .find_map(|(to, menu)| {
                let suffix = path.strip_prefix(to)?;
                (suffix.is_empty() || suffix.starts_with('/')).then_some(menu)
            })
            .unwrap_or(&self.home)
    }
}

struct Menu {
    desktop: String,
    mobile: String,
}

fn menu(modules: Modules, selected: &str) -> Menu {
    let mut desktop = String::new();
    let mut mobile = String::new();
    for (i, (to, label)) in items(modules).enumerate() {
        let active = selected == to;
        let current = if active { r#"aria-current="page""# } else { "" };
        let _ = write!(
            desktop,
            r#"<li><a href="{to}" {current} class="relative block px-3.5 py-2 text-[15px] tracking-[0.12em] transition-colors duration-300 {}">{label}
<span aria-hidden="true" class="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-accent transition-[opacity,scale] duration-500 ease-[var(--ease-out-expo)] {}"></span></a></li>"#,
            if active {
                "text-body"
            } else {
                "text-muted hover:text-body"
            },
            if active {
                "scale-100 opacity-100"
            } else {
                "scale-0 opacity-0"
            }
        );
        let _ = write!(
            mobile,
            r#"<li class="border-b border-hairline"><a href="{to}" {current} class="flex items-baseline gap-5 py-5 transition-colors {}"><span class="eyebrow w-6 shrink-0" aria-hidden="true">{:02}</span><span class="font-serif text-[2rem] leading-none tracking-[0.08em]">{label}</span></a></li>"#,
            if active { "text-accent" } else { "text-body" },
            i + 1
        );
    }
    Menu { desktop, mobile }
}

pub fn shell(ctx: &Context, path: &str, body: &str) -> String {
    let name = ctx.settings.html("siteName");
    let Menu { desktop, mobile } = ctx.navigation.lookup(path);
    let account = user_menu(ctx, path);
    let theme = if path == "/admin" || path.starts_with("/admin/") {
        crate::themes::default_theme()
    } else {
        ctx.theme
    };
    (theme.shell)(&crate::themes::Shell {
        name: &name,
        desktop,
        mobile,
        body,
        account: &account,
        search: &icon("search", "size-4"),
        menu: &icon("menu", "size-[18px]"),
        close: &icon("x", "size-[18px]"),
        sun: &icon(
            "sun",
            "site-sun absolute inset-0 size-[18px] transition-all duration-300",
        ),
        moon: &icon(
            "moon",
            "site-moon absolute inset-0 size-[18px] transition-all duration-300",
        ),
        footer: &footer(ctx, theme),
        palette: &palette(ctx, path),
    })
}

pub fn user_menu(ctx: &Context, path: &str) -> String {
    let Some(user) = ctx.user.as_ref() else {
        let from = if path == "/login" {
            String::new()
        } else {
            format!("?from={}", login_target(ctx.modules, path))
        };
        return format!(
            r#"<a href="/login{from}" aria-label="登录" class="capsule capsule--sm capsule--collapse-sm border border-hairline text-sm text-muted transition-colors hover:border-[var(--line-strong)] hover:text-body">{}<span class="max-sm:hidden">登录</span></a>"#,
            icon("log-in", "size-4")
        );
    };
    let name = user.html("name");
    let email = user.html("email");
    let admin = user.text("role") == "super_admin";
    let role = if admin {
        r#"<p class="eyebrow mt-2 flex items-center gap-2 !text-accent"><span class="size-1.5 rounded-full bg-accent" aria-hidden="true"></span>超级管理员</p>"#
    } else {
        ""
    };
    let hash = user
        .text("email")
        .encode_utf16()
        .fold(0i32, |h, c| h.wrapping_mul(31).wrapping_add(c as i32));
    let hue = [12, 28, 42, 190, 210, 260, 320][hash.unsigned_abs() as usize % 7];
    let avatar = if user.href("avatar").is_empty() {
        esc(&user
            .text("name")
            .chars()
            .take(1)
            .collect::<String>()
            .to_uppercase())
    } else {
        format!(
            r#"<img src="{}" alt="" class="size-full object-cover">"#,
            user.href("avatar")
        )
    };
    let item = "capsule capsule--sm capsule--menu w-full text-sm text-muted transition-colors hover:bg-subtle hover:text-body";
    let backend = if admin {
        format!(
            r#"<a href="/admin" class="{item}">{}管理后台</a>"#,
            icon("layout-dashboard", "size-4")
        )
    } else {
        String::new()
    };
    format!(
        r#"<details class="relative" id="user-menu">
<summary aria-label="账号菜单：{name}" class="grid size-9 cursor-pointer place-items-center overflow-hidden rounded-full text-sm font-medium text-white transition-transform hover:scale-105" style="background:hsl({hue} 55% 58%)">{avatar}</summary>
<div class="absolute right-0 top-12 w-60 overflow-hidden rounded-[var(--radius-panel)] border border-[var(--line-strong)] bg-page p-1.5">
<div class="mb-1.5 border-b border-hairline px-3 pb-3 pt-2.5">
<p class="truncate font-serif text-base">{name}</p><p class="mt-0.5 truncate font-mono text-xs text-faint">{email}</p>{role}</div>
<a href="/me" class="{item}">{}个人中心</a>{backend}
<form action="/api/auth/logout" method="post"><input type="hidden" name="_csrf" value="{}"><button type="submit" class="{item} hover:text-[var(--danger)]">{}退出登录</button></form></div></details>"#,
        icon("user", "size-4"),
        esc(&ctx.csrf),
        icon("log-out", "size-4")
    )
}

fn footer_col(
    title: &str,
    items: impl IntoIterator<Item = (String, String)>,
    external: bool,
) -> String {
    let target = if external {
        r#"target="_blank" rel="me noopener noreferrer""#
    } else {
        ""
    };
    let mut out = format!(
        r#"<div><p class="eyebrow mb-5 !text-[var(--surface-ink-fg-3)]">{title}</p><ul class="space-y-3">"#
    );
    for (url, label) in items {
        let _ = write!(
            out,
            r#"<li><a href="{url}" {target} class="link-line text-[var(--surface-ink-fg-2)] transition-colors hover:text-[var(--surface-ink-fg)]">{label}</a></li>"#
        );
    }
    out.push_str("</ul></div>");
    out
}

fn legal(settings: &V) -> String {
    let mut out = String::new();
    for (key, href) in [("icpNumber", "icpUrl"), ("policeNumber", "policeUrl")] {
        let label = settings.html(key);
        if label.is_empty() {
            continue;
        }
        let mut url = settings.href(href);
        if url.is_empty() {
            if key == "icpNumber" {
                url = "https://beian.miit.gov.cn/".into();
            } else if let Some(code) = settings
                .text(key)
                .split(|c: char| !c.is_ascii_digit())
                .find(|s| s.len() >= 10)
            {
                url = format!("https://beian.mps.gov.cn/#/query/webSearch?code={code}");
            } else {
                let _ = write!(out, "<p>{label}</p>");
                continue;
            }
        }
        let shield = if key == "policeNumber" {
            icon("shield-check", "size-3.5")
        } else {
            String::new()
        };
        let _ = write!(
            out,
            r#"<a href="{url}" target="_blank" rel="noopener noreferrer nofollow" class="inline-flex items-center gap-1.5 transition-colors hover:text-[var(--surface-ink-fg)]">{shield}{label}</a>"#
        );
    }
    out.push_str(&if_text(settings.text("footerText"), ""));
    out
}

fn footer(ctx: &Context, theme: &crate::themes::Theme) -> String {
    let settings = &ctx.settings;
    let name = settings.text("siteName");
    let tagline = clauses(settings.fallback("footerTagline", settings.text("siteDescription")));
    let mail=ctx.socials.list().iter().find_map(|s|s.text("url").strip_prefix("mailto:"))
        .map(|s|format!(r#"<a href="mailto:{0}" class="group mt-10 inline-flex items-center gap-3 text-lg"><span class="link-line">{0}</span>{1}</a>"#,
            esc(s),icon("arrow-up-right","size-5 text-[var(--accent-bright)] transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5")))
        .unwrap_or_default();
    let subscribe = [
        ("/rss.xml", "RSS"),
        ("/feed.json", "JSON Feed"),
        ("/sitemap.xml", "站点地图"),
    ];
    let owned = |(to, label): (&str, &str)| (to.to_owned(), label.to_owned());
    let mut nav = footer_col("内容", items(ctx.modules).map(owned), false);
    nav += &footer_col("订阅", subscribe.map(owned), false);
    if !ctx.socials.list().is_empty() {
        nav += &footer_col(
            "别处",
            ctx.socials
                .list()
                .iter()
                .map(|s| (social_href(s), s.html("label"))),
            true,
        );
    }
    let glyphs=name.chars().map(|c|format!(r#"<span data-glyph class="relative inline-block origin-[50%_85%]"><span class="opacity-[0.92]">{0}</span><span data-ink class="absolute inset-0 text-[var(--accent-bright)] opacity-0">{0}</span></span>"#,esc(&c.to_string()))).collect::<String>();
    (theme.footer)(&crate::themes::Footer {
        tagline: &tagline,
        mail: &mail,
        nav: &nav,
        glyphs: &glyphs,
        seal: &seal(name, "size-24"),
        name: &esc(name),
        legal: &legal(settings),
        year: &Utc::now()
            .with_timezone(&beijing())
            .format("%Y")
            .to_string(),
    })
}
