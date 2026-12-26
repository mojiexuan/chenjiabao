use super::*;
use crate::themes::{ALL, DEFAULT_ID, Pack, Stored};
use axum::{
    Form,
    body::Bytes,
    extract::rejection::FormRejection,
    response::{IntoResponse, Redirect},
};
use ui::*;

pub(super) const PATH: &str = "/admin/themes";
pub(super) const TITLE: &str = "主题管理";
pub(super) const PACKAGES: &str = "/admin/themes/packages";
pub(super) const UPLOAD: &str = "/admin/themes/packages/upload";

#[derive(serde::Deserialize)]
pub(super) struct Choice {
    theme: String,
    digest: Option<String>,
}

pub(super) async fn activate(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    choice: std::result::Result<Form<Choice>, FormRejection>,
) -> Result<Redirect> {
    ensure_admin(&ctx)?;
    let Form(choice) = choice.map_err(|_| bad("请选择要启用的主题"))?;
    crate::themes::activate(&s, &choice.theme, choice.digest.as_deref()).await?;
    Ok(Redirect::to(PATH))
}

pub(super) fn render(ctx: &Context) -> String {
    let mut body = heading(
        "系统",
        TITLE,
        "启用后，所有访客都会看到新的前台样式。后台外观和访客的明暗偏好保持不变。",
        &(btn(
            &format!(r#"href="{PACKAGES}""#),
            "主题包",
            "package",
            "secondary",
        ) + &btn(
            r#"href="/" target="_blank" rel="noopener""#,
            "查看前台",
            "arrow-up-right",
            "secondary",
        )),
    );
    // Reuse the homepage's brush stroke without duplicating SVG filter and mask IDs.
    body += &grid();
    for theme in ALL {
        body += &card(
            ctx,
            theme.id,
            theme.name,
            theme.description,
            theme.preview,
            None,
        );
    }
    if let Some(pack) = &ctx.theme_pack {
        body += &package_card(ctx, pack);
    }
    body + "</div>"
}

fn grid() -> String {
    format!(
        r#"<svg aria-hidden="true" class="absolute size-0"><symbol id="theme-enso" viewBox="0 0 480 480">{}</symbol></svg>
        <div class="grid gap-6 md:grid-cols-2">"#,
        crate::site::enso()
    )
}

fn package_card(ctx: &Context, pack: &Pack) -> String {
    let m = &pack.manifest;
    card(
        ctx,
        &m.id,
        &m.name,
        &m.description,
        pack.preview(),
        Some(&pack.digest),
    )
}

fn selected(ctx: &Context) -> &str {
    ctx.theme_pack
        .as_ref()
        .map_or(ctx.theme.id, |p| &p.manifest.id)
}

fn card(
    ctx: &Context,
    theme_id: &str,
    name: &str,
    description: &str,
    preview: [&str; 3],
    digest: Option<&str>,
) -> String {
    let id = esc(theme_id);
    let stamp = digest
        .map(|v| format!(r#"<input type="hidden" name="digest" value="{}">"#, esc(v)))
        .unwrap_or_default();
    let (current, border, action) = if theme_id == selected(ctx) {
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
                  <input type="hidden" name="theme" value="{id}">{stamp}{}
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
    let default = if theme_id == DEFAULT_ID {
        r#"<span class="text-xs text-muted">默认</span>"#
    } else {
        ""
    };
    let [bg, fg, accent] = preview.map(esc);
    let summary = esc(description);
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
        name = esc(name),
    )
}

pub(super) async fn packages(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Response> {
    ensure_admin(&ctx)?;
    index(&s, &ctx, None).await
}

pub(super) async fn upload(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    archive: Bytes,
) -> Result<Response> {
    ensure_admin(&ctx)?;
    finish(&s, &ctx, crate::themes::install(&s, &archive).await).await
}

#[derive(serde::Deserialize)]
pub(super) struct Removal {
    id: String,
    digest: String,
    confirm: Option<String>,
}

pub(super) async fn uninstall(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    form: std::result::Result<Form<Removal>, FormRejection>,
) -> Result<Response> {
    ensure_admin(&ctx)?;
    let result = match form {
        Ok(Form(input)) if input.confirm.as_deref() == Some("1") => {
            crate::themes::uninstall(&s, &input.id, &input.digest).await
        }
        _ => Err(bad("请勾选确认卸载")),
    };
    finish(&s, &ctx, result).await
}

async fn finish(s: &AppState, ctx: &Context, result: Result<()>) -> Result<Response> {
    match result {
        Ok(()) => Ok(Redirect::to(PACKAGES).into_response()),
        Err(err) if err.status.is_client_error() => index(s, ctx, Some(err)).await,
        Err(err) => Err(err),
    }
}

async fn index(s: &AppState, ctx: &Context, error: Option<Error>) -> Result<Response> {
    let (entries, counts) = tokio::try_join!(crate::themes::list(s), read::badges(s, ctx.modules))?;
    let title = "主题包";
    let mut body = heading(
        "系统",
        title,
        "上传 ZIP 主题包，为宣纸或青瓷布局更换配色。安装后需手动启用。",
        &btn(
            &format!(r#"href="{PATH}""#),
            "返回主题管理",
            "arrow-left",
            "secondary",
        ),
    );
    let mut status = StatusCode::OK;
    if let Some(error) = error {
        status = error.status;
        body += &format!(
            r#"<p class="mb-6 border-l-2 border-[var(--danger)] pl-4 text-sm" role="alert">{}</p>"#,
            esc(&error.message)
        );
    }
    body += &format!(
        r#"<form action="{UPLOAD}" method="post" enctype="multipart/form-data" class="panel mb-10">
          <input type="hidden" name="_csrf" value="{}">
          <label for="theme-package" class="field-label">安装主题包</label>
          <p id="theme-help" class="field-hint">ZIP 不超过 96 KiB，根目录仅包含一份不超过 8 KiB 的 theme.json。</p>
          <div class="mt-4 flex flex-wrap items-center gap-4">
            <input type="file" name="package" id="theme-package" required accept=".zip,application/zip" aria-describedby="theme-help" class="min-w-0 max-w-full flex-1 text-sm">
            {}
          </div>
        </form>"#,
        esc(&ctx.csrf),
        btn(r#"type="submit""#, "安装", "upload", "")
    );
    if entries.is_empty() {
        body += &blank("package", "尚未安装主题包", "");
    } else {
        body += &grid();
        for item in entries {
            body += &row(ctx, &item);
        }
        body += "</div>";
    }
    let full = shell::frame(ctx, PATH, title, &body, counts);
    let mut response = document(ctx, title, &full);
    *response.status_mut() = status;
    Ok(response)
}

fn row(ctx: &Context, item: &Stored) -> String {
    let id = esc(&item.id);
    let mut html = format!(r#"<section class="min-w-0" data-installed-theme="{id}">"#);
    if let Some(pack) = &item.pack {
        html += &package_card(ctx, pack);
        html += &format!(
            r#"<p class="mt-3 break-all text-sm text-muted">{} · {} · {id}</p>"#,
            esc(pack.shell.name),
            esc(&pack.manifest.version)
        );
    } else {
        html += &format!(
            r#"<p class="break-all text-sm" role="alert">{id} 校验失败，请切换到内置主题后重新安装。</p>"#
        );
    }
    if selected(ctx) != item.id {
        html += &format!(
            r#"<form action="{PACKAGES}" method="post" class="mt-3 flex flex-wrap items-center gap-4">
                <input type="hidden" name="_csrf" value="{}">
                <input type="hidden" name="id" value="{id}">
                <input type="hidden" name="digest" value="{}">
                <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="1" required>确认卸载</label>
                {}
            </form>"#,
            esc(&ctx.csrf),
            esc(&item.digest),
            btn(r#"type="submit""#, "卸载", "trash-2", "secondary sm")
        );
    }
    html + "</section>"
}
