use super::*;

pub fn enso() -> &'static str {
    include_str!("../../templates/site/enso.svg")
}

pub fn seal(name: &str, size: &str) -> String {
    let mut chars = name.chars().take(4).collect::<Vec<_>>();
    if chars.len() == 3 {
        chars.push('印');
    }
    if chars.len() == 4 {
        chars = vec![chars[2], chars[0], chars[3], chars[1]];
    }
    let cells = chars
        .into_iter()
        .map(|c| format!("<span>{}</span>", esc(&c.to_string())))
        .collect::<String>();
    format!(
        r#"<span aria-hidden="true" class="seal relative inline-block shrink-0 rotate-[-4deg] rounded-[6px] bg-[var(--accent-bright)] text-[var(--color-paper)] {size}">
<span class="absolute inset-[7%] rounded-[3px] border-[1.5px] border-current opacity-85"></span>
<span class="absolute inset-[12%] grid grid-cols-2 grid-rows-2 place-items-center font-serif font-semibold leading-none" style="font-size:30cqw">{cells}</span></span>"#
    )
}

pub fn page_header(eyebrow: &str, title: &str, description: &str, meta: &str) -> String {
    let summary = if description.is_empty() && meta.is_empty() {
        String::new()
    } else {
        format!(
            r#"<div class="mt-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">{}{}</div>"#,
            if_text(description, "max-w-xl text-lg leading-relaxed text-muted"),
            if_text(meta, "eyebrow shrink-0")
        )
    };
    format!(
        r#"<header class="container-page pb-12 pt-14 md:pb-16 md:pt-24">
<div class="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-12">
<p class="eyebrow flex items-center gap-3 md:col-span-3 md:pt-5"><span class="size-1.5 rounded-full bg-accent" aria-hidden="true"></span>{}</p>
<div class="md:col-span-9"><h1 class="text-display" data-heading>{}</h1>{summary}</div></div>
<div class="mt-12 h-px bg-[var(--line-strong)] md:mt-16" aria-hidden="true"></div></header>"#,
        esc(eyebrow),
        esc(title)
    )
}

pub(super) fn section(index: u8, eyebrow: &str, title: &str, desc: &str, to: &str) -> String {
    let number = if index == 0 {
        String::new()
    } else {
        format!(
            r#"<span class="text-accent" aria-hidden="true">{index:02}</span><span aria-hidden="true" class="h-px w-6 bg-[var(--line-strong)]"></span>"#
        )
    };
    let link = if to.is_empty() {
        String::new()
    } else {
        format!(
            r#"<a href="{to}" class="group inline-flex shrink-0 items-center gap-2 pb-1.5 text-sm text-body"><span class="link-line">查看全部</span>
<span aria-hidden="true" class="grid size-8 place-items-center rounded-full border border-[var(--line-strong)] transition-[background-color,border-color,color] duration-300 group-hover:border-[var(--fg)] group-hover:bg-[var(--fg)] group-hover:text-[var(--bg)]">{}</span></a>"#,
            icon(
                "arrow-right",
                "size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-rotate-45"
            )
        )
    };
    format!(
        r#"<div class="mb-12 grid grid-cols-1 gap-x-8 gap-y-5 border-t border-[var(--line-strong)] pt-5 md:mb-16 md:grid-cols-12">
<p class="eyebrow flex items-center gap-3 md:col-span-3 md:pt-2">{number}<span>{eyebrow}</span></p>
<div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 md:col-span-9">
<div class="min-w-0"><h2 class="text-display-sm">{title}</h2>{}</div>{link}</div></div>"#,
        if_text(desc, "mt-4 max-w-lg leading-relaxed text-muted")
    )
}

pub fn empty(symbol: &str, title: &str, desc: &str) -> String {
    format!(
        r#"<div class="flex flex-col items-center py-24 text-center">
<span class="grid size-16 place-items-center rounded-full border border-[var(--line-strong)] text-faint" aria-hidden="true">{}</span>
<p class="mt-6 font-serif text-2xl">{}</p>{}</div>"#,
        icon(symbol, "size-6"),
        esc(title),
        if_text(desc, "mx-auto mt-3 max-w-sm text-[15px] text-muted")
    )
}

pub fn button(primary: bool, large: bool) -> String {
    let tone = if primary {
        "bg-[var(--fg)] text-[var(--bg)] hover:bg-[var(--accent)] hover:text-[var(--on-accent)]"
    } else {
        "border border-[var(--line-strong)] text-body hover:border-[var(--fg)] hover:bg-[var(--fg)] hover:text-[var(--bg)]"
    };
    let size = if large {
        "capsule--lg text-[15px]"
    } else {
        "capsule--md text-sm"
    };
    format!(
        "capsule inline-flex items-center justify-center font-medium transition-[background-color,color,border-color,transform] duration-300 ease-[var(--ease-out-expo)] disabled:pointer-events-none disabled:opacity-50 active:scale-[0.97] {tone} {size}"
    )
}

pub fn clauses(text: &str) -> String {
    text.split_inclusive(['，', '。', '、', '；', '！', '？', '：', '—'])
        .map(|s| format!(r#"<span class="whitespace-nowrap">{}</span>"#, esc(s)))
        .collect()
}

pub(super) fn social_href(v: &V) -> String {
    if v.text("url").starts_with("mailto:") {
        v.html("url")
    } else {
        v.href("url")
    }
}

pub(super) fn social_row(ctx: &Context, small: bool) -> String {
    let (size, symbol) = if small {
        ("size-9", "size-4")
    } else {
        ("size-11", "size-[18px]")
    };
    let mut out = String::from(r#"<ul class="flex flex-wrap items-center gap-2">"#);
    for s in ctx.socials.list() {
        let key = s.text("icon").to_ascii_lowercase();
        let kind = match key.as_str() {
            "github" | "twitter" | "youtube" | "instagram" | "mail" | "rss" | "linkedin" => &key,
            "x" => "twitter",
            "bilibili" => "tv",
            "email" => "mail",
            "wechat" => "message-circle",
            "telegram" => "send",
            "weibo" | "zhihu" | "juejin" => "globe",
            _ => "link-2",
        };
        let label = s.html("label");
        let _ = write!(
            out,
            r#"<li><a href="{}" target="_blank" rel="me noopener noreferrer" title="{label}" aria-label="{label}" class="group grid place-items-center rounded-full border border-[var(--line-strong)] text-muted transition-colors duration-300 hover:border-[var(--fg)] hover:bg-[var(--fg)] hover:text-[var(--bg)] {size}">{}</a></li>"#,
            social_href(s),
            icon(kind, symbol)
        );
    }
    out.push_str("</ul>");
    out
}

pub fn image(src: &str, alt: &str, class: &str, sizes: &str, eager: bool) -> String {
    let safe = external(src);
    if safe.is_empty() {
        return String::new();
    }
    let priority = if eager {
        r#"loading="eager" fetchpriority="high""#
    } else {
        r#"loading="lazy""#
    };
    let responsive = if src.contains("/chenjiabao/blog/")
        && !src.contains("x-oss-process")
        && !src
            .split('?')
            .next()
            .unwrap_or_default()
            .to_lowercase()
            .ends_with(".gif")
        && !src.contains(".svg")
    {
        let separator = if safe.contains('?') { "&amp;" } else { "?" };
        let set=[320,480,720,960,1440,1920].map(|w|format!("{safe}{separator}x-oss-process=image/resize,w_{w},m_lfit,limit_1/quality,q_80/format,webp {w}w")).join(", ");
        format!(r#"srcset="{set}" sizes="{sizes}""#)
    } else {
        String::new()
    };
    format!(
        r#"<img src="{safe}" alt="{}" decoding="async" {priority} {responsive} class="{class}" data-cover-img>"#,
        esc(alt)
    )
}

pub(super) fn dot(category: &V) -> String {
    let color = category.text("color");
    if !color.starts_with('#')
        || color.len() != 7
        || !color[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        return String::new();
    }
    format!(
        r#"<span class="size-1.5 rounded-full" style="background-color:{color}" aria-hidden="true"></span>"#
    )
}
