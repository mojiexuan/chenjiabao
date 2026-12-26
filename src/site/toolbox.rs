use super::*;

pub(super) async fn render(state: &AppState, ctx: &Context, index: u8) -> String {
    if !ctx.modules.toolbox() {
        return String::new();
    }
    let Ok(groups) = crate::plugins::toolbox::list(state).await else {
        return String::new();
    };
    let groups = groups.list();
    if groups.is_empty() {
        return String::new();
    }
    let plugin = ctx.theme.attr(r#" data-plugin="toolbox""#);
    let mut out = format!(
        r#"<section{plugin}>{}<div class="grid grid-cols-2 gap-x-6 gap-y-12 sm:gap-x-10 lg:grid-cols-4">"#,
        section(index, "Toolbox", ctx.options.toolbox_html(), "", "")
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
