use super::*;

fn hero(ctx: &Context) -> String {
    let settings = &ctx.settings;
    let signature = if settings.text("authorName").is_empty() {
        String::new()
    } else {
        format!(
            r#"<div class="hero-sign flex items-center gap-4 md:col-span-4 md:col-start-9 md:justify-end"><span class="h-px w-10 bg-[var(--line-strong)]" aria-hidden="true"></span>
<span class="font-hand text-[2rem] leading-none text-body">{}</span>{}</div>"#,
            settings.html("authorName"),
            seal(settings.text("siteName"), "size-12")
        )
    };
    (ctx.theme.hero)(&crate::themes::Hero {
        enso: enso(),
        signature: &signature,
        intro: &if_text(
            settings.text("heroIntro"),
            "hero-intro max-w-xl text-lg leading-[1.9] text-muted",
        ),
        tagline: &clauses(settings.text("siteDescription")),
        motto: &if_text(
            settings.text("heroMotto"),
            "hero-meta eyebrow max-sm:hidden",
        ),
        primary: &button(true, true),
        secondary: &button(false, true),
        arrow: &icon(
            "arrow-right",
            "size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1",
        ),
    })
}

fn stats(v: &V, gallery: bool) -> String {
    let (columns, views_edges) = if gallery {
        ("md:grid-cols-4", "border-l pl-5 max-md:border-t md:pl-6")
    } else {
        (
            "md:grid-cols-3",
            "max-md:col-span-2 max-md:border-t pl-1 md:border-l md:pl-6",
        )
    };
    let mut html = format!(
        r#"<div class="container-page" data-reveal><dl class="grid grid-cols-2 border-y border-[var(--line-strong)] {columns}">"#,
    );
    for (i, (label, key, edges)) in [
        Some(("文章", "posts", "pl-1 md:pl-0")),
        Some(("视频", "videos", "border-l pl-5 md:pl-6")),
        gallery.then_some(("照片", "photos", "pl-1 max-md:border-t md:border-l md:pl-6")),
        Some(("阅读", "views", views_edges)),
    ]
    .into_iter()
    .flatten()
    .enumerate()
    {
        let value = v.num(key);
        let _ = write!(
            html,
            r#"<div class="flex flex-col justify-between gap-6 border-hairline py-7 md:py-10 md:pr-6 {edges}"><dt class="eyebrow flex items-center gap-2"><span class="text-accent">{:02}</span>{label}</dt>
<dd class="font-serif text-5xl font-normal leading-none tabular-nums tracking-tight md:text-6xl"><span data-count="{value}">{}</span></dd></div>"#,
            i + 1,
            thousands(value)
        );
    }
    html.push_str("</dl></div>");
    html
}

fn recent(items: &[V]) -> String {
    let mut out = String::from(
        r#"<div class="relative" id="recent"><ol class="border-t border-[var(--line-strong)]">"#,
    );
    for (i, p) in items.iter().enumerate() {
        let cat = &p["category"];
        let _ = write!(
            out,
            r#"<li data-reveal class="border-b border-hairline"><a href="/posts/{}" data-preview="{}" class="group grid grid-cols-[2.5rem_1fr_auto] items-baseline gap-x-4 py-7 md:grid-cols-[4rem_1fr_10rem_8rem_2rem] md:gap-x-6 md:py-9">
<span class="eyebrow tabular-nums" aria-hidden="true">{:02}</span>
<h3 class="min-w-0 truncate font-serif text-xl leading-snug max-md:col-span-2 md:text-[1.75rem]">{}</h3>
<span class="eyebrow inline-flex items-center gap-2 max-md:col-start-2 max-md:row-start-2 max-md:mt-3">{}{}</span>
<time datetime="{}" class="eyebrow tabular-nums max-md:col-start-3 max-md:row-start-2 max-md:mt-3 max-md:text-right">{}</time>
<span class="justify-self-end max-md:hidden" aria-hidden="true">{}</span></a></li>"#,
            slug(p),
            p.href("coverImage"),
            items.len() - i,
            p.html("title"),
            dot(cat),
            esc(cat.fallback("name", "未分类")),
            p.html("publishedAt"),
            date(p.text("publishedAt")),
            icon(
                "arrow-up-right",
                "size-5 text-faint transition-[color,transform] duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-45 group-hover:text-accent"
            )
        );
    }
    out.push_str(r#"</ol><div class="pointer-events-none absolute left-0 top-0 z-10 hidden md:block" id="recent-preview" aria-hidden="true"><img class="aspect-[4/3] w-64 -translate-x-1/2 -translate-y-[115%] rounded-[var(--radius-media)] object-cover opacity-0 transition-opacity duration-500" alt=""></div></div>"#);
    out
}

pub async fn index(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
    OriginalUri(uri): OriginalUri,
) -> Result<Response> {
    let settings = &ctx.settings;
    let home = content::get(&state, &ctx, "/api/home", "");
    let (data, extension) = if let Some(plan) = &state.packages.home {
        let (data, extension) = tokio::join!(
            home,
            plan.render(&state, settings, settings.text("siteName"), "/")
        );
        (data?, extension)
    } else {
        (home.await?, None)
    };
    let blocks = hot::Blocks {
        after: extension.as_ref().map_or("", |b| b.after.as_str()),
        ..Default::default()
    };
    hot::render(&state, &ctx, &uri, &[&data], blocks, |ctx, blocks| {
        render(ctx, &data, blocks.after)
    })
}

fn render(ctx: &Context, data: &V, after: &str) -> Result<String> {
    let settings = &ctx.settings;
    let mut html = hero(ctx);
    html.push_str(after);
    html += &stats(&data["stats"], ctx.modules.gallery());
    let showcase = data["showcase"].list();
    if let Some(lead) = showcase.first() {
        let heading = section(
            1,
            "Featured",
            "精选文章",
            "花了些时间打磨的几篇，值得一读。",
            "/posts",
        );
        let _ = write!(
            html,
            r#"<section class="container-page pt-28 md:pt-40">{heading}<div class="grid grid-cols-1 gap-x-10 gap-y-14 md:grid-cols-12"><div data-reveal class="md:col-span-7">{}</div>"#,
            cards::post(lead, true, true, false)
        );
        if showcase.len() > 1 {
            html.push_str(r#"<div class="flex flex-col gap-14 md:col-span-5 md:pt-24">"#);
            for p in showcase.iter().skip(1).take(2) {
                let _ = write!(
                    html,
                    "<div data-reveal>{}</div>",
                    cards::post(p, false, false, false)
                );
            }
            html.push_str("</div>");
        }
        html.push_str("</div></section>");
    }
    if !data["recent"].list().is_empty() {
        let _ = write!(
            html,
            r#"<section class="container-page pt-28 md:pt-40">{}{}</section>"#,
            section(2, "Recent", "最近更新", "", "/posts"),
            recent(data["recent"].list())
        );
    }
    let projects = data["projects"].list();
    if !projects.is_empty() {
        let _ = write!(
            html,
            r#"<section class="container-page pt-28 md:pt-40">{}{}</section>"#,
            section(
                3,
                "Projects",
                "在做的东西",
                "工作之外的一些小项目，点进去就是它们自己的地方。",
                "/projects"
            ),
            cards::grid(projects, |p, _| cards::project(p, false))
        );
    }
    if !data["categories"].list().is_empty() {
        let heading = section(
            if projects.is_empty() { 3 } else { 4 },
            "Topics",
            "按主题浏览",
            "",
            "",
        );
        let _ = write!(
            html,
            r#"<section class="container-page pt-28 md:pt-40">{heading}<div class="flex flex-wrap items-baseline gap-x-10 gap-y-6 md:gap-x-16">"#
        );
        for category in data["categories"].list() {
            let _ = write!(
                html,
                r#"<a data-reveal href="/categories/{}" class="group inline-flex items-start gap-2"><span class="font-serif text-[clamp(2.75rem,7vw,5.5rem)] leading-none transition-colors duration-500 group-hover:text-accent">{}</span><sup class="eyebrow mt-2 tabular-nums">{:02}</sup></a>"#,
                slug(category),
                category.html("name"),
                category.num("postCount")
            );
        }
        html.push_str("</div></section>");
    }
    let name = settings.text("siteName");
    let description = settings.text("siteDescription");
    Page::new(ctx,"/",format!("{name} · 个人站点"),description).schema(json!({
        "@context":"https://schema.org","@type":"WebSite","name":name,"url":ctx.base,"description":description,"inLanguage":"zh-CN",
        "author":{"@type":"Person","name":settings.fallback("authorName",name),"url":format!("{}/about",ctx.base)},
        "potentialAction":{"@type":"SearchAction","target":format!("{}/posts?q={{search_term_string}}",ctx.base),"query-input":"required name=search_term_string"},
    })).html(&html)
}
