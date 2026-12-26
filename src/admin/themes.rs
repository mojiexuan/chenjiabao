use super::*;
use crate::themes::{ALL, DEFAULT_ID, Theme};
use axum::{Form, extract::rejection::FormRejection, response::Redirect};
use ui::*;

pub(super) const PATH: &str = "/admin/themes";
pub(super) const TITLE: &str = "主题管理";

#[derive(serde::Deserialize)]
pub(super) struct Choice {
    theme: String,
}

pub(super) async fn activate(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    choice: std::result::Result<Form<Choice>, FormRejection>,
) -> Result<Redirect> {
    ensure_admin(&ctx)?;
    let Form(choice) = choice.map_err(|_| bad("请选择要启用的主题"))?;
    crate::themes::activate(&s, &choice.theme).await?;
    Ok(Redirect::to(PATH))
}

pub(super) fn render(ctx: &Context) -> String {
    let mut body = heading(
        "系统",
        TITLE,
        "启用后，所有访客都会看到新的前台样式。后台外观和访客的明暗偏好保持不变。",
        &btn(
            r#"href="/" target="_blank" rel="noopener""#,
            "查看前台",
            "arrow-up-right",
            "secondary",
        ),
    );
    // Reuse the homepage's brush stroke without duplicating SVG filter and mask IDs.
    body += &format!(
        r#"<svg aria-hidden="true" class="absolute size-0"><symbol id="theme-enso" viewBox="0 0 480 480">{}</symbol></svg>
        <div class="grid gap-6 md:grid-cols-2">"#,
        crate::site::enso()
    );
    for theme in ALL {
        body += &card(ctx, theme);
    }
    body + "</div>"
}

fn card(ctx: &Context, theme: &Theme) -> String {
    let id = esc(theme.id);
    let (current, border, action) = if theme.id == ctx.theme.id {
        (
            r#" aria-current="true""#,
            "border-[var(--accent)]",
            format!(
                r#"<span class="inline-flex items-center gap-1.5 text-sm font-medium text-accent">{}当前主题</span>"#,
                icon16("check")
            ),
        )
    } else {
        (
            "",
            "border-hairline",
            format!(
                r#"<form action="{PATH}" method="post">
                  <input type="hidden" name="_csrf" value="{}">
                  <input type="hidden" name="theme" value="{id}">{}
                </form>"#,
                esc(&ctx.csrf),
                btn(
                    &format!(r#"type="submit" aria-describedby="theme-{id}""#),
                    "启用",
                    "",
                    ""
                )
            ),
        )
    };
    let default = if theme.id == DEFAULT_ID {
        r#"<span class="text-xs text-muted">默认</span>"#
    } else {
        ""
    };
    let [bg, fg, accent] = theme.preview.map(esc);
    format!(
        r##"<article data-theme-id="{id}" aria-labelledby="theme-{id}"{current} class="min-w-0 overflow-hidden rounded-[var(--radius-panel)] border bg-card {border}">
          <div aria-hidden="true" style="--bg:{bg};--fg:{fg};--accent:{accent};--accent-bright:{accent}" class="relative isolate overflow-hidden border-b border-hairline bg-page px-6 py-7 text-body">
            <svg viewBox="0 0 480 480" class="absolute -right-3 top-1/2 -z-10 w-2/5 max-w-44 -translate-y-1/2 opacity-80"><use href="#theme-enso"/></svg>
            <div class="flex w-2/3 items-center gap-2 text-xs"><span class="size-1.5 shrink-0 rounded-full bg-accent"></span><span class="truncate">{site}</span></div>
            <p class="mt-5 line-clamp-2 h-16 w-2/3 break-words font-serif text-2xl leading-8">{description}</p>
            <span class="mt-5 block h-1 w-12 rounded-full bg-accent"></span>
          </div>
          <div class="p-6">
            <div class="flex min-h-11 flex-wrap items-center justify-between gap-3">
              <div class="flex flex-wrap items-center gap-2"><h2 id="theme-{id}" class="font-serif text-2xl">{name}</h2>{default}</div>
              {action}
            </div>
            <p class="mt-2 text-sm leading-relaxed text-muted">{summary}</p>
          </div>
        </article>"##,
        site = e(&ctx.settings, "siteName"),
        description = e(&ctx.settings, "siteDescription"),
        name = esc(theme.name),
        summary = esc(theme.description),
    )
}
