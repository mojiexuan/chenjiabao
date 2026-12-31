use super::*;
use ui::*;

type Nav = (&'static str, &'static str, &'static str);
const NAV: &[(&str, &[Nav])] = &[
    ("概览", &[("/admin", "仪表盘", "lucide:layout-dashboard")]),
    (
        "内容",
        &[
            ("/admin/posts", "文章", "lucide:file-text"),
            ("/admin/posts/new", "写文章", "lucide:pen-line"),
            ("/admin/categories", "分类", "lucide:folder-tree"),
            ("/admin/tags", "标签", "lucide:tags"),
            ("/admin/videos", "视频", "lucide:video"),
            ("/admin/albums", "相册", "lucide:image"),
            ("/admin/projects", "项目", "lucide:boxes"),
            ("/admin/media", "媒体库", "lucide:folder-open"),
            ("/admin/timeline", "时间线", "lucide:milestone"),
            ("/admin/toolbox", "工具箱", "lucide:wrench"),
        ],
    ),
    (
        "社区",
        &[
            ("/admin/comments", "评论", "lucide:message-square"),
            ("/admin/users", "用户", "lucide:users"),
            ("/admin/links", "友链", "lucide:link-2"),
        ],
    ),
    (
        "系统",
        &[
            (plugins::PATH, plugins::TITLE, "lucide:blocks"),
            (packages::PATH, packages::TITLE, "lucide:package"),
            (monitor::PATH, monitor::TITLE, "lucide:activity"),
            (themes::PATH, themes::TITLE, "lucide:palette"),
            ("/admin/socials", "社交账号", "lucide:share-2"),
            ("/admin/settings", "站点设置", "lucide:settings"),
        ],
    ),
];

fn enabled(modules: Modules, path: &str) -> bool {
    modules.admin_enabled(path.strip_prefix("/admin/").unwrap_or_default())
}

pub fn nav_items(modules: Modules) -> Vec<Nav> {
    NAV.iter()
        .flat_map(|(_, items)| items.iter().copied())
        .filter(|(path, _, _)| enabled(modules, path))
        .collect()
}

pub fn menu(path: &str) -> Option<Nav> {
    NAV.iter()
        .flat_map(|(_, items)| items.iter())
        .copied()
        .filter(|(to, _, _)| {
            *to == path
                || matches!(*to, "/admin/posts" | "/admin/albums" | packages::PATH)
                    && path.strip_prefix(*to).is_some_and(|s| s.starts_with('/'))
        })
        .max_by_key(|(to, _, _)| to.len())
}

fn sidebar(path: &str, counts: (i64, i64), modules: Modules) -> String {
    let selected = match menu(path) {
        Some(("/admin/posts/new", ..)) => "/admin/posts",
        Some((to, ..)) => to,
        None => path,
    };
    let mut out = String::new();
    for (idx, (group, entries)) in NAV.iter().enumerate() {
        let margin = if idx == 0 { "" } else { "mt-6" };
        out += &format!(
            r#"<div class="{margin}"><p class="eyebrow mb-2 px-5 adm-label">{group}</p><ul class="space-y-0.5 px-2.5">"#
        );
        for &(to, label, name) in *entries {
            if to == "/admin/posts/new" || !enabled(modules, to) {
                continue;
            }
            let count = match to {
                "/admin/comments" => counts.0,
                "/admin/links" => counts.1,
                _ => 0,
            };
            let current = selected == to;
            let (classes, dot) = if current {
                (
                    "bg-subtle font-medium text-body",
                    r#"<span class="adm-current absolute right-3 top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-accent"></span>"#,
                )
            } else {
                ("text-muted hover:text-body", "")
            };
            let badge = if count > 0 {
                format!(
                    r#"<span class="adm-label ml-auto mr-3 font-mono text-xs tabular-nums text-accent">{count}</span>"#
                )
            } else {
                String::new()
            };
            out += &format!(
                r#"<li><a href="{to}" title="{label}"{} class="group relative capsule capsule--sm capsule--leading w-full justify-start text-sm transition-colors duration-300 {classes}">{dot}{}<span class="truncate adm-label">{label}</span>{badge}</a></li>"#,
                active(current),
                icon(name, "size-[17px] shrink-0")
            );
        }
        out += "</ul></div>";
    }
    out
}

fn breadcrumbs(path: &str, title: &str) -> String {
    if path == "/admin" {
        return r#"<nav aria-label="面包屑" class="min-w-0 flex-1 text-sm font-medium" aria-current="page">仪表盘</nav>"#.to_owned();
    }
    let home = r#"<a href="/admin" class="link-line shrink-0 text-muted hover:text-body">后台</a>"#;
    let sep =
        r#"<span class="mx-2 shrink-0 font-mono text-xs text-faint" aria-hidden="true">/</span>"#;
    let (to, label, _) = menu(path).unwrap_or(NAV[0].1[0]);
    let label = if path == to {
        label.to_owned()
    } else if to == packages::PATH {
        format!(
            r#"<span class="hidden shrink-0 items-center sm:flex"><a href="{to}" class="link-line text-muted">{label}</a>{sep}</span><span class="truncate font-medium">{}</span>"#,
            esc(title)
        )
    } else {
        format!(
            r#"<a href="{to}" class="link-line shrink-0 text-muted">{label}</a>{sep}<span class="truncate font-medium">{}</span>"#,
            esc(title)
        )
    };
    format!(
        r#"<nav aria-label="面包屑" class="flex min-w-0 flex-1 items-center gap-1 text-sm"><span class="hidden min-[24rem]:contents">{home}{sep}</span><div class="flex min-w-0 items-center font-medium" aria-current="page">{label}</div></nav>"#
    )
}

pub fn frame(ctx: &Context, path: &str, title: &str, body: &str, counts: (i64, i64)) -> String {
    let pending = counts.0 + counts.1;
    let badge = if pending > 0 {
        format!(
            r#"<span class="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[10px] tabular-nums text-on-accent">{}</span>"#,
            if pending > 99 {
                "99+".to_string()
            } else {
                pending.to_string()
            }
        )
    } else {
        String::new()
    };
    let pending_url = if !ctx.modules.comments() || counts.0 == 0 && counts.1 > 0 {
        "/admin/links"
    } else {
        "/admin/comments?status=pending"
    };
    let notifications = if ctx.modules.comments() || ctx.modules.links() {
        format!(
            r#"<a class="adm-circle relative" href="{pending_url}" aria-label="{pending} 项待处理">{}{badge}</a>"#,
            icon16("bell")
        )
    } else {
        String::new()
    };
    format!(
        r#"<div id="admin-shell" class="flex min-h-dvh bg-page text-body">
      <div data-close-drawer hidden class="fixed inset-0 z-40 cursor-close bg-[var(--fg)]/30 backdrop-blur-sm lg:hidden"></div>
      <aside id="admin-sidebar" class="fixed inset-y-0 left-0 z-50 hidden h-dvh w-64 shrink-0 border-r border-hairline transition-[width] duration-300 ease-[var(--ease-out-expo)] lg:sticky lg:top-0 lg:block lg:w-56">
        <div class="flex h-full flex-col bg-page">
          <div class="adm-brand flex h-16 shrink-0 items-center gap-2.5 border-b border-hairline px-4">
            <a href="/" title="回到前台" class="flex min-w-0 items-center gap-2.5"><img class="size-7 shrink-0 object-cover" alt="" src="/assets/logo.png">
              <span class="adm-label truncate font-serif text-[15px] font-medium tracking-[0.06em]">{site}</span></a>
          </div>
          <nav aria-label="后台导航" class="flex-1 overflow-y-auto overscroll-contain py-5">{nav}</nav>
          <div class="adm-foot flex shrink-0 items-center justify-between gap-1 border-t border-hairline p-2">
            <button type="button" aria-label="切换主题" class="adm-circle" data-theme-toggle><span class="dark:hidden">{sun}</span><span class="hidden dark:block">{moon}</span></button>
            <button type="button" aria-label="切换侧栏" class="adm-circle max-lg:!hidden" data-collapse>{collapse}</button>
          </div>
        </div>
      </aside>
      <div class="flex min-w-0 flex-1 flex-col">
        <header class="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2.5 border-b border-hairline bg-[var(--bg)]/85 px-5 backdrop-blur-md md:px-10">
          <button class="adm-circle lg:!hidden" aria-label="打开导航" aria-controls="admin-sidebar" data-open-drawer>{menu_icon}</button>
          {crumb}
          <button type="button" data-open="command" class="capsule capsule--sm border border-hairline text-sm text-muted transition-colors hover:border-[var(--line-strong)] hover:text-body max-sm:!hidden">{search}搜索<kbd class="rounded-full bg-subtle px-2 py-0.5 font-mono text-[10px]">⌘K</kbd></button>
          {new_post}<a href="/admin/posts/new" aria-label="写文章" class="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--fg)] text-[var(--bg)] sm:hidden">{pen}</a>
          {notifications}
          {account}
        </header>
        <main class="relative flex-1"><div class="relative mx-auto max-w-6xl px-5 py-10 md:px-10 md:py-14">{body}</div></main>
      </div>
    </div>{palette}"#,
        site = e(&ctx.settings, "siteName"),
        nav = sidebar(path, counts, ctx.modules),
        moon = icon("moon", "size-[18px]"),
        sun = icon("sun", "size-[18px]"),
        collapse = icon16("panel-left-close"),
        menu_icon = icon16("menu"),
        crumb = breadcrumbs(path, title),
        search = icon16("search"),
        new_post = btn(
            "href=\"/admin/posts/new\"",
            "写文章",
            "pen-line",
            "sm max-sm:!hidden"
        ),
        pen = icon16("pen-line"),
        account = crate::site::user_menu(ctx, path),
        palette = crate::site::palette(ctx, path)
    )
}
