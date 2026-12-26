use super::*;

pub(super) const GRID: &str =
    "grid grid-cols-1 gap-x-8 gap-y-16 md:grid-cols-2 lg:grid-cols-3 lg:gap-x-10";

pub(super) fn grid(items: &[V], card: impl Fn(&V, bool) -> String) -> String {
    let mut body = format!(r#"<div class="{GRID}">"#);
    for (i, item) in items.iter().enumerate() {
        let _ = write!(body, r#"<div data-reveal>{}</div>"#, card(item, i < 3));
    }
    body.push_str("</div>");
    body
}

pub(super) fn cover(src: &str, title: &str, priority: bool, ink: bool, overlay: &str) -> String {
    let (background, color) = if ink {
        ("bg-[var(--surface-ink)]", "text-[var(--surface-ink-fg)]")
    } else {
        ("bg-subtle", "text-[var(--fg)]")
    };
    let glyph = esc(&title.trim().chars().next().unwrap_or('·').to_string());
    let photo = image(
        src,
        title,
        "size-full object-cover motion-safe:transition-[filter,opacity,transform] motion-safe:duration-700 motion-safe:ease-[var(--ease-out-expo)] group-hover:scale-[1.035]",
        "(min-width:1024px) 33vw, (min-width:768px) 50vw, 100vw",
        priority,
    );
    format!(
        r#"<div class="relative isolate overflow-hidden {background} rounded-[var(--radius-media)] aspect-[4/3]"><div class="texture-grain pointer-events-none absolute inset-0 -z-10 grid place-items-center overflow-hidden" aria-hidden="true"><span class="font-serif text-[clamp(5.5rem,12vw,9rem)] leading-none {color} opacity-[0.86]">{glyph}</span></div>{photo}{overlay}</div>"#
    )
}

pub(super) fn post(p: &V, priority: bool, large: bool, compact: bool) -> String {
    let frame = if compact {
        String::new()
    } else {
        let overlay = format!(
            r#"<span class="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-[var(--bg)] text-body opacity-0 transition-opacity duration-500 group-hover:opacity-100" aria-hidden="true">{}</span>"#,
            icon(
                "arrow-up-right",
                "size-4 rotate-45 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-0"
            )
        );
        cover(
            p.text("coverImage"),
            p.text("title"),
            priority,
            false,
            &overlay,
        )
    };
    let category = &p["category"];
    let cat = if category.is_null() {
        String::new()
    } else {
        format!(
            r#"<span class="inline-flex items-center gap-1.5 text-body">{}{}</span>"#,
            dot(category),
            category.html("name")
        )
    };
    let size = if large {
        "text-[1.75rem] md:text-[2.125rem]"
    } else if compact {
        "text-xl"
    } else {
        "text-[1.375rem]"
    };
    let border = if compact {
        "border-t border-hairline"
    } else {
        ""
    };
    let summary = if large {
        "max-w-xl text-base"
    } else {
        "text-[15px]"
    };
    format!(
        r#"<article class="group relative flex h-full flex-col"><a href="/posts/{}" class="flex h-full flex-1 flex-col">{frame}
<div class="flex flex-1 flex-col pt-5 {border}">
<div class="eyebrow flex flex-wrap items-center gap-x-3 gap-y-1">{cat}<time datetime="{}">{}</time><span>{} 分钟</span></div>
<h3 class="mt-3 truncate font-serif leading-snug {size}"><span class="link-line">{}</span></h3>
<p class="mt-3 line-clamp-2 min-h-[2lh] leading-relaxed text-muted {summary}">{}</p></div></a></article>"#,
        slug(p),
        p.html("publishedAt"),
        date(p.text("publishedAt")),
        p.num("readingTime").max(1),
        p.html("title"),
        p.html("excerpt")
    )
}

pub(super) fn project(p: &V, priority: bool) -> String {
    let overlay = format!(
        r#"<span class="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-[var(--bg)] text-body transition-[background-color,color] duration-300 group-hover:bg-[var(--fg)] group-hover:text-[var(--bg)]" aria-hidden="true">{}</span>"#,
        icon(
            "arrow-up-right",
            "size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-45"
        )
    );
    let photo = cover(
        p.text("coverImage"),
        p.text("name"),
        priority,
        false,
        &overlay,
    );
    let name = p.html("name");
    let host = p
        .text("url")
        .split('/')
        .nth(2)
        .unwrap_or_default()
        .trim_start_matches("www.");
    let year = if p.num("year") > 0 {
        format!(
            r#"<span class="tabular-nums">{}</span><span class="meta-sep">"#,
            p.num("year")
        )
    } else {
        String::from("<span>")
    };
    let repo = if p.href("repoUrl").is_empty() {
        String::new()
    } else {
        format!(
            r#"<a href="{}" target="_blank" rel="noopener noreferrer" aria-label="{name} 的源码（在新标签页打开）" class="relative z-10 ml-auto inline-flex shrink-0 items-center gap-1.5 text-xs text-muted transition-colors hover:text-body">{}源码</a>"#,
            p.href("repoUrl"),
            icon("code-xml", "size-3.5")
        )
    };
    let stack = if_text(
        &p.text("techStack").replace(", ", " / "),
        "min-w-0 truncate font-mono text-xs text-faint",
    );
    format!(
        r#"<article class="group relative flex h-full flex-col">{photo}
<div class="flex flex-1 flex-col pt-5">
<p class="eyebrow flex flex-wrap items-center gap-x-4 gap-y-1">{year}{}</span></p>
<h3 class="mt-3 truncate font-serif text-[1.375rem] leading-snug"><a href="{}" target="_blank" rel="noopener noreferrer" class="after:absolute after:inset-0 after:content-['']"><span class="link-line">{name}</span><span class="sr-only">（在新标签页打开）</span></a></h3>
<p class="mt-3 line-clamp-2 min-h-[2lh] text-[15px] leading-relaxed text-muted">{}</p>
<div class="mt-auto flex min-h-5 items-center justify-between gap-x-6 pt-4">{stack}{repo}</div></div></article>"#,
        esc(host),
        p.href("url"),
        p.html("description")
    )
}
