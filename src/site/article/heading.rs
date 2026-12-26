use super::*;

pub(super) fn hero(post: &V) -> String {
    let covers = post["covers"].list();
    let mut background = String::new();
    let mut controls = String::new();
    for (i, c) in covers.iter().enumerate() {
        let opacity = if i == 0 { "opacity-100" } else { "opacity-0" };
        let photo = image(
            c.text("url"),
            "",
            "size-full scale-105 object-cover",
            "100vw",
            i == 0,
        );
        let _ = write!(
            background,
            r#"<div data-cover class="absolute inset-0 -z-10 transition-opacity duration-[1200ms] ease-linear {opacity}">{photo}</div>"#
        );
        if covers.len() > 1 {
            let _ = write!(
                controls,
                r#"<button type="button" data-cover-index="{i}" aria-label="显示第 {} 张封面" aria-current="{}" class="grid h-6 place-items-center"><span class="block h-0.5 rounded-full transition-all duration-500"></span></button>"#,
                i + 1,
                i == 0
            );
        }
    }
    let (frame, top, crumb, meta, color, shadow, summary, update) = if covers.is_empty() {
        controls.push_str(
            r#"<div class="mt-12 h-px bg-[var(--line-strong)] md:mt-16" aria-hidden="true"></div>"#,
        );
        (
            "",
            "pt-12 md:pt-20",
            "text-faint hover:text-body",
            "",
            "text-body",
            "",
            "text-muted",
            "",
        )
    } else {
        background.push_str(r#"<div aria-hidden="true" class="absolute inset-0 -z-10 bg-black/45 backdrop-blur-[6px] backdrop-saturate-[1.15]"></div>
<div aria-hidden="true" class="absolute inset-x-0 bottom-0 -z-10 h-2/3 bg-gradient-to-t from-black/70 to-transparent"></div>"#);
        if !controls.is_empty() {
            controls = format!(r#"<div class="mt-8 flex gap-1.5">{controls}</div>"#);
        }
        (
            "min-h-[19rem] sm:min-h-[21rem] lg:min-h-[24rem] bg-[var(--surface-ink)] text-white",
            "pt-16",
            "text-white/70 hover:text-white",
            "!text-white/75",
            "text-white",
            "[text-shadow:0_1px_24px_rgba(0,0,0,0.35)]",
            "text-white/85",
            "!text-white/60",
        )
    };
    let category = &post["category"];
    let cat = if category.is_null() {
        String::new()
    } else {
        format!(
            r#"<a href="/categories/{}" class="inline-flex items-center gap-2 transition-opacity hover:opacity-70 {color}">{}{}</a>"#,
            slug(category),
            dot(category),
            category.html("name")
        )
    };
    let published = post.text("publishedAt");
    let revised = timestamp(published)
        .zip(timestamp(post.text("updatedAt")))
        .filter(|(p, u)| (*u - *p).num_seconds() > 86400)
        .map(|(_, u)| {
            format!(
                r#"<p class="eyebrow mt-6 {update}">修订于 {}</p>"#,
                u.format("%Y.%m.%d")
            )
        })
        .unwrap_or_default();
    let excerpt = if_text(
        post.text("excerpt"),
        &format!("mt-6 max-w-2xl text-lg leading-[1.8] {summary}"),
    );
    format!(
        r#"<header id="post-hero" class="relative isolate flex items-end overflow-hidden {frame}">{background}
<div class="container-reading w-full pb-12 md:pb-16 {top}">
<span id="post-crumb"><a href="/posts" class="group mb-10 inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] transition-colors {crumb}">{}文章 / Writing</a></span>
<div class="eyebrow flex flex-wrap items-center gap-x-4 gap-y-2 {meta}">{cat}
<time datetime="{}" class="meta-sep">{}</time><span class="meta-sep">{} 分钟</span>
<span class="meta-sep">{} 次阅读</span></div>
<h1 class="mt-6 max-w-[18em] text-balance font-serif text-[clamp(2rem,4.2vw,3.5rem)] leading-[1.22] {shadow}">{}</h1>{excerpt}{revised}{controls}</div></header>"#,
        icon(
            "arrow-left",
            "size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-x-1"
        ),
        esc(published),
        date(published),
        post.num("readingTime").max(1),
        thousands(post.num("views")),
        post.html("title")
    )
}

pub(super) fn contents(toc: &[V]) -> (String, String) {
    if toc.len() < 2 {
        return Default::default();
    }
    let mut items = String::new();
    for heading in toc {
        let indent = if heading.num("level") > 2 {
            "pl-7 text-[13px]"
        } else {
            "pl-3.5"
        };
        let _ = write!(
            items,
            r##"<li><a href="#{}" data-toc class="relative block py-1.5 leading-snug transition-colors duration-300 text-faint hover:text-body {indent}">
<span class="absolute left-0 top-[0.8em] size-1.5 rounded-full bg-accent transition-[opacity,scale] duration-300" aria-hidden="true"></span>{}</a></li>"##,
            encode(heading.text("id")),
            heading.html("text")
        );
    }
    let nav = format!(
        r#"<div class="mb-4 flex items-center justify-between gap-2"><p class="eyebrow">目录 / Contents</p><span data-read-percent class="eyebrow tabular-nums">00%</span></div>
<div class="mb-4 h-px w-full bg-hairline"><div data-read-progress class="h-px origin-left bg-[var(--fg)] transition-transform duration-500 ease-out"></div></div>
<ul class="space-y-0.5 text-sm">{items}</ul>"#
    );
    let desktop = format!(
        r#"<nav aria-label="文章目录" class="sticky top-24 max-h-[calc(100dvh-8rem)] overflow-y-auto pr-2">{nav}</nav>"#
    );
    let mobile = format!(
        r#"<button type="button" data-open="post-toc" aria-label="打开目录" class="fixed bottom-[4.75rem] right-5 z-40 grid size-11 place-items-center rounded-full border border-hairline bg-[color-mix(in_oklab,var(--card)_90%,transparent)] shadow-lg backdrop-blur transition-transform active:scale-95 xl:hidden">{}</button>
<dialog id="post-toc" aria-label="文章目录" class="site-dialog fixed inset-x-0 bottom-0 mt-auto w-full max-h-[70dvh] max-w-none overflow-y-auto rounded-t-[var(--radius-panel)] border-t border-hairline bg-card text-body p-5 pb-8 backdrop:bg-black/45 backdrop:backdrop-blur-sm">
<div class="mb-4 flex items-center justify-between"><h2 class="font-serif text-lg">目录</h2><button type="button" data-close aria-label="关闭" class="grid size-9 place-items-center rounded-full text-muted transition-colors hover:bg-subtle">{}</button></div><nav>{nav}</nav></dialog>"#,
        icon("list", "size-5"),
        icon("x", "size-5")
    );
    (desktop, mobile)
}
