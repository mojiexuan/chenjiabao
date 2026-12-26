use super::*;

pub(super) async fn index(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Response> {
    let data = crate::plugins::links::list(&state).await?;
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
    out.push_str("<div");
    out.push_str(ctx.theme.attr(r#" data-plugin="links""#));
    out.push_str(r#" class="container-page space-y-28 pt-10 md:space-y-36">"#);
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
