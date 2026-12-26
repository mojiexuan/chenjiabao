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
    let (events, toolbox) = tokio::join!(
        content::get(&state, &ctx, "/api/timeline", ""),
        crate::plugins::business::toolbox(&state, &ctx, 1)
    );
    let events = events.unwrap_or_default();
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
    if !toolbox.is_empty() {
        out += &toolbox;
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
