use super::*;

pub async fn projects(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Response> {
    let data = content::get(&state, &ctx, "/api/projects", "").await?;
    let list = data.list();
    let count = if list.is_empty() {
        String::new()
    } else {
        format!("共 {} 个", list.len())
    };
    let title = page_header(
        "Projects",
        "项目",
        "工作之外做的一些东西。有的已经在跑，有的还在长。",
        &count,
    );
    let cards = if list.is_empty() {
        empty("boxes", "还没有项目", "手上这个还没做完，做完就挂上来。")
    } else {
        cards::grid(list, cards::project)
    };
    let body = format!(r#"{title}<div class="container-page pt-10">{cards}</div>"#);
    let author = ctx
        .settings
        .fallback("authorName", ctx.settings.text("siteName"));
    let items=list.iter().enumerate().map(|(i,p)|json!({
        "@type":"ListItem","position":i+1,"item":{"@type":"CreativeWork","name":p["name"],"url":p["url"],"description":p["description"],"image":p["coverImage"],"dateCreated":p["year"],"keywords":p["techStack"],"author":{"@type":"Person","name":author}}
    })).collect::<Vec<_>>();
    Ok(Page::new(&ctx,"/projects","项目","工作之外做的一些东西：工具、实验和还在长的小项目。")
        .schema(json!({"@context":"https://schema.org","@type":"ItemList","url":format!("{}/projects",ctx.base),"itemListElement":items})).render(&body))
}

pub async fn links(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Response> {
    let data = content::get(&state, &ctx, "/api/links", "").await?;
    let list = data.list();
    let count = if list.is_empty() {
        String::new()
    } else {
        format!("{} 位邻居", list.len())
    };
    let mut out = page_header(
        "Friends",
        "友链",
        "互联网上还有很多认真写东西的人，这些是我常逛的。",
        &count,
    );
    out.push_str(r#"<div class="container-page space-y-28 pt-10 md:space-y-36">"#);
    if list.is_empty() {
        out += &empty("users", "还没有友链", "等你来做第一个。");
    } else {
        out.push_str(r#"<div class="grid grid-cols-1 gap-x-10 sm:grid-cols-2 lg:grid-cols-3">"#);
        for item in list {
            let avatar = if item.href("avatar").is_empty() {
                format!(
                    r#"<span class="grid size-12 shrink-0 place-items-center rounded-full bg-subtle font-serif text-lg">{}</span>"#,
                    esc(&item.text("name").chars().take(1).collect::<String>())
                )
            } else {
                image(
                    item.text("avatar"),
                    "",
                    "size-12 shrink-0 rounded-full object-cover grayscale-[0.4] transition-[filter] duration-500 group-hover:grayscale-0",
                    "48px",
                    false,
                )
            };
            let _ = write!(
                out,
                r#"<a data-reveal href="{}" target="_blank" rel="noopener noreferrer" class="group flex items-start gap-4 border-t border-hairline py-7">{avatar}<div class="min-w-0 flex-1">
<p class="flex items-start justify-between gap-3"><span class="truncate font-serif text-xl leading-snug"><span class="link-line">{}</span></span>{}</p>{}</div></a>"#,
                item.href("url"),
                item.html("name"),
                icon(
                    "arrow-up-right",
                    "mt-1 size-4 shrink-0 text-faint transition-[color,transform] duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-45 group-hover:text-accent"
                ),
                if_text(
                    item.text("description"),
                    "mt-2 line-clamp-2 text-sm leading-relaxed text-muted"
                )
            );
        }
        out.push_str("</div>");
    }
    if ctx.settings["linkApplyEnabled"].as_bool().unwrap_or(true) {
        let _ = write!(
            out,
            include_str!("../../templates/site/link-form.html"),
            primary = button(true, false),
            csrf = esc(&ctx.csrf),
            field = "h-11 w-full border-b border-[var(--line-strong)] bg-transparent text-[15px] outline-none transition-colors placeholder:text-faint focus:border-[var(--fg)]",
            arrow = icon(
                "arrow-right",
                "size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
            )
        );
    }
    out.push_str("</div>");
    Ok(Page::new(&ctx, "/links", "友链", "一些值得一逛的独立博客和个人站点。").render(&out))
}

fn tools(groups: &[V], index: u8) -> String {
    let mut out = format!(
        r#"<section>{}<div class="grid grid-cols-2 gap-x-6 gap-y-12 sm:gap-x-10 lg:grid-cols-4">"#,
        section(index, "Toolbox", "在用的工具", "", "")
    );
    for (i, g) in groups.iter().enumerate() {
        let _ = write!(
            out,
            r#"<div data-reveal class="border-t border-[var(--line-strong)] pt-6">
<p class="eyebrow">{:02} · {}</p><ul class="mt-5 space-y-2.5">"#,
            i + 1,
            g.html("name")
        );
        for tool in g["tools"].list() {
            let _ = write!(
                out,
                r#"<li class="font-serif text-xl">{}</li>"#,
                tool.html("name")
            );
        }
        out.push_str("</ul></div>");
    }
    out.push_str("</div></section>");
    out
}

fn timeline(events: &[V], index: u8) -> String {
    let mut out = format!(
        r#"<section>{}<ol class="border-t border-[var(--line-strong)]">"#,
        section(index, "Timeline", "一些节点", "", "")
    );
    for entry in events {
        let Some(dt) = timestamp(entry.text("occurredAt")) else {
            continue;
        };
        let _ = write!(
            out,
            r#"<li data-reveal class="grid grid-cols-1 gap-3 border-b border-hairline py-8 md:grid-cols-12 md:gap-8 md:py-10">
<div class="md:col-span-3"><p class="font-serif text-4xl tabular-nums text-faint md:text-5xl">{}</p><p class="mt-2 font-mono text-xs text-faint">{}</p></div>
<div class="md:col-span-9"><p class="font-serif text-2xl">{}</p>{}</div></li>"#,
            dt.format("%Y"),
            dt.format("%m-%d %H:%M:%S"),
            entry.html("title"),
            if_text(entry.text("description"), "mt-2 leading-relaxed text-muted")
        );
    }
    out.push_str("</ol></section>");
    out
}

fn elsewhere(items: &[V], index: u8) -> String {
    let mut out = format!(
        r#"<section>{}<ul class="border-t border-[var(--line-strong)]">"#,
        section(index, "Elsewhere", "找到我", "下面这些地方我都会看。", "")
    );
    for item in items {
        let url = social_href(item);
        let short = url
            .trim_start_matches("mailto:")
            .trim_start_matches("https://")
            .trim_start_matches("http://")
            .trim_end_matches('/');
        let _ = write!(
            out,
            r#"<li class="border-b border-hairline"><a href="{url}" target="_blank" rel="me noopener noreferrer" class="group flex items-center justify-between gap-6 py-6">
<span class="font-serif text-2xl transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-2 md:text-3xl">{}</span>
<span class="flex items-center gap-4"><span class="eyebrow max-sm:hidden">{short}</span>{}</span></a></li>"#,
            item.html("label"),
            icon(
                "arrow-up-right",
                "size-5 text-faint transition-[color,transform] duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-45 group-hover:text-accent"
            )
        );
    }
    out.push_str("</ul></section>");
    out
}

pub async fn about(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Response> {
    let (events, groups) = tokio::join!(
        content::get(&state, &ctx, "/api/timeline", ""),
        content::get(&state, &ctx, "/api/toolbox", "")
    );
    let events = events.unwrap_or_default();
    let groups = groups.unwrap_or_default();
    let settings = &ctx.settings;
    let author = settings.fallback("authorName", settings.text("siteName"));
    let desc = settings.fallback("aboutIntro", settings.text("authorBio"));
    let mut out = page_header("About", "关于我", desc, "");
    out.push_str(r#"<div class="container-page space-y-28 pt-10 md:space-y-36">"#);
    let text = settings.text("aboutPreface").trim();
    if !text.is_empty() {
        let _ = write!(
            out,
            r#"<section class="grid grid-cols-1 gap-10 md:grid-cols-12"><aside class="flex items-center gap-4 md:col-span-3 md:flex-col md:items-start">{}<div><p class="eyebrow">自述 / Preface</p>
<p class="mt-2 font-hand text-3xl leading-none">{}</p></div></aside><div data-reveal class="prose md:col-span-8 lg:col-span-7">"#,
            seal(settings.text("siteName"), "size-16"),
            esc(author)
        );
        for p in text
            .replace("\r\n", "\n")
            .split("\n\n")
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let _ = write!(out, "<p>{}</p>", esc(p));
        }
        out.push_str("</div></section>");
    }
    let mut index = 1;
    if !groups.list().is_empty() {
        out += &tools(groups.list(), index);
        index += 1;
    }
    if !events.list().is_empty() {
        out += &timeline(events.list(), index);
        index += 1;
    }
    if !ctx.socials.list().is_empty() {
        out += &elsewhere(ctx.socials.list(), index);
    }
    out.push_str("</div>");
    let same_as = ctx
        .socials
        .list()
        .iter()
        .filter(|s| !s.href("url").is_empty())
        .map(|s| s.text("url"))
        .collect::<Vec<_>>();
    let mut person = json!({"@context":"https://schema.org","@type":"Person","name":author,"description":desc,"url":ctx.base,"sameAs":same_as});
    if let Some(mail) = ctx
        .socials
        .list()
        .iter()
        .find_map(|s| s.text("url").strip_prefix("mailto:"))
    {
        person["email"] = json!(mail);
    }
    Ok(Page::new(&ctx, "/about", "关于", desc)
        .schema(person)
        .render(&out))
}
