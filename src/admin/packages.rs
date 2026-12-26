//! Native HTML forms keep the full inspection and installation flow usable
//! without JavaScript. No package data is interpreted as markup or script.
use super::*;
use crate::plugins::packages::{self as registry, Command, Info, Panel, Preview};
use axum::{
    Form,
    body::Bytes,
    extract::{Path, rejection::FormRejection},
    response::{IntoResponse, Redirect},
};
use std::fmt::Write;
use ui::*;

pub(super) const PATH: &str = "/admin/plugins/packages";
pub(super) const PREVIEW: &str = "/admin/plugins/packages/preview";
pub(super) const DETAIL: &str = "/admin/plugins/packages/{id}";
pub(super) const TITLE: &str = "第三方插件";

pub(super) async fn page(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    Query(query): Query<Params>,
) -> Result<Response> {
    ensure_admin(&ctx)?;
    let changed = query.get("changed").and_then(|v| v.parse().ok());
    index(&s, &ctx, changed, None).await
}

pub(super) async fn detail(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    Path(id): Path<String>,
) -> Result<Response> {
    ensure_admin(&ctx)?;
    let (page, counts) = tokio::try_join!(
        registry::admin_page(&s, &ctx, &id),
        read::badges(&s.db, ctx.modules)
    )?;
    let back = btn(
        &format!(r#"href="{PATH}#package-{}""#, esc(&id)),
        "返回插件列表",
        "arrow-left",
        "secondary",
    );
    // Only the host's component renderer produces this fragment.
    let body = format!(
        r#"<article data-package-id="{}" class="[overflow-wrap:anywhere]">{}<div class="whitespace-pre-wrap text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{}</div></article>"#,
        esc(&id),
        heading("第三方插件", &page.name, &id, &back),
        page.html
    );
    let full = shell::frame(&ctx, &format!("{PATH}/{id}"), &page.name, &body, counts);
    Ok(document(&ctx, &page.name, &full))
}

pub(super) async fn preview(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    body: Bytes,
) -> Result<Response> {
    ensure_admin(&ctx)?;
    match registry::preview(&s, &body).await {
        Ok(candidate) => {
            let body = review(&ctx, &candidate);
            let counts = read::badges(&s.db, ctx.modules).await?;
            Ok(render(&ctx, &body, StatusCode::OK, counts))
        }
        Err(err) => failed(&s, &ctx, err).await,
    }
}

pub(super) async fn change(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    input: std::result::Result<Form<Command>, FormRejection>,
) -> Result<Response> {
    let actor = admin_id(&ctx)?;
    let Ok(Form(command)) = input else {
        return failed(&s, &ctx, bad("请检查插件、操作和配置版本")).await;
    };
    let changed = command.revision.saturating_add(1);
    match registry::change(&s, command, actor).await {
        Ok(()) => Ok(Redirect::to(&format!("{PATH}?changed={changed}#result")).into_response()),
        Err(err) => failed(&s, &ctx, err).await,
    }
}

async fn failed(s: &AppState, ctx: &Context, err: Error) -> Result<Response> {
    if err.status.is_client_error() {
        return index(s, ctx, None, Some(err)).await;
    }
    Err(err)
}

fn render(ctx: &Context, body: &str, status: StatusCode, counts: (i64, i64)) -> Response {
    let full = shell::frame(ctx, PATH, TITLE, body, counts);
    let mut response = document(ctx, TITLE, &full);
    *response.status_mut() = status;
    response
}

async fn index(
    s: &AppState,
    ctx: &Context,
    changed: Option<u64>,
    error: Option<Error>,
) -> Result<Response> {
    let (panel, counts) = tokio::try_join!(registry::panel(s), read::badges(&s.db, ctx.modules))?;
    let mut body = heading(
        "系统",
        TITLE,
        "上传新插件或同一插件的更高版本。核对来源和权限后，再确认安装或升级。",
        &btn(
            r#"href="/admin/plugins""#,
            "内置插件",
            "blocks",
            "secondary",
        ),
    );
    let mut status = StatusCode::OK;
    if let Some(err) = error {
        status = err.status;
        body += &format!(
            r#"<p role="alert" class="panel mb-8 text-sm"><span class="block break-all border-l-2 border-[var(--danger)] pl-4">{}</span></p>"#,
            esc(&err.message)
        );
    } else if let Some(record) = panel
        .history
        .first()
        .filter(|r| Some(r.revision) == changed)
    {
        body += &format!(
            r#"<p id="result" role="status" class="mb-6 flex scroll-mt-20 items-center gap-2 text-sm">{}<span>已{} <bdi class="break-all font-mono">{}</bdi></span></p>"#,
            icon16("check"),
            plugins::action_label(&record.action),
            esc(&record.id)
        );
    }
    body += &format!(
        r#"<form action="{PREVIEW}" method="post" enctype="multipart/form-data" data-action="preview" class="panel mb-10">
        <input type="hidden" name="_csrf" value="{}">
        <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <label for="package" class="flex items-center gap-2 font-serif text-xl">{}上传插件包</label>
          <span class="font-mono text-xs text-muted">.mjx.json · 最大 {} KiB</span>
        </div>
        <div class="mt-6 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
          <input type="file" id="package" name="package" accept=".mjx.json,.json,application/json" aria-describedby="upload-note" required
            class="block w-full min-w-0 truncate text-sm text-muted file:mr-3 file:cursor-pointer file:rounded-full file:border file:border-hairline file:bg-page file:px-4 file:py-2 file:text-sm file:text-body hover:file:border-[var(--line-strong)] sm:flex-1">
          {}
        </div>
        <p id="upload-note" class="mt-5 border-t border-hairline pt-4 text-sm leading-relaxed text-muted">WebAssembly 模块最大 {} KiB。检查通过后可核对文件摘要，确认前不会更改站点。</p>
        </form>"#,
        esc(&ctx.csrf),
        icon("package-plus", "size-5"),
        registry::MAX_PACKAGE_BYTES / 1024,
        btn(r#"type="submit""#, "检查插件包", "arrow-right", ""),
        crate::plugins::sandbox::MAX_WASM_BYTES / 1024
    );
    body += &installed(ctx, &panel);
    body += &plugins::history(&panel.history);
    Ok(render(ctx, &body, status, counts))
}

fn review(ctx: &Context, candidate: &Preview) -> String {
    let info = &candidate.info;
    let (action, label, description) = if candidate.previous.is_some() {
        (
            "upgrade",
            "确认升级",
            "升级会替换当前版本，保留原来的启停状态。",
        )
    } else if info.slot == "none" {
        (
            "install",
            "确认安装",
            "安装后会立即启用。此插件不在前台展示。",
        )
    } else {
        (
            "install",
            "确认安装",
            "安装后会立即启用，所有访客都能看到插件输出。",
        )
    };
    let mut body = heading(
        "第三方插件",
        "核对插件包",
        description,
        &btn(
            r#"href="/admin/plugins/packages""#,
            "取消",
            "arrow-left",
            "secondary",
        ),
    );
    let mut extra = format!(
        r#"<input type="hidden" name="bundle" value="{}">
        <input type="hidden" name="digest" value="{}">"#,
        esc(&candidate.bundle),
        esc(&info.digest)
    );
    let scope = if info.api == 2 {
        extra += &grant_fields(info);
        "插件在前台运行时可读取当前页的公开标题和路径。其他数据和功能由你逐项授权。插件无法直接访问文件、网络或数据库。每次运行最多使用 1 MiB 线性内存，并受指令预算限制。"
    } else {
        "插件只能读取公开页面的标题和路径，返回纯文本。它无法访问文件、网络或数据库。每次运行最多使用 1 MiB 线性内存，并受指令预算限制。"
    };
    body += &format!(
        r#"<article data-package-id="{}" data-version="{}" class="panel">
          {}
          {}
          <div class="mt-6 border-t border-hairline pt-6">
            <h3 class="flex items-center gap-2 text-sm font-medium">{}沙箱权限</h3>
            <p class="mt-2 text-sm leading-relaxed text-muted">{scope}</p>
          </div>
          <div class="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6">
            <p class="max-w-xl text-sm leading-relaxed text-muted">请与发布者提供的 SHA-256 核对。文件摘要无法验证发布者身份，请仅安装来源可信的插件。</p>
            {}
          </div>
        </article>"#,
        esc(&info.id),
        esc(&info.version),
        identity(info, candidate.previous.as_deref()),
        metadata(info),
        icon16("shield-check"),
        form(
            ctx,
            candidate.revision,
            &info.id,
            action,
            &extra,
            &btn(r#"type="submit""#, label, "package-check", "")
        )
    );
    body
}

fn installed(ctx: &Context, panel: &Panel) -> String {
    let total = panel.entries.len();
    let limit = registry::MAX_PACKAGES;
    let enabled = panel.entries.iter().filter(|e| e.enabled).count();
    let mut html = format!(
        r#"<section class="mb-12" aria-label="已安装">
        <header class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 class="font-serif text-xl">已安装</h2>
        <span class="font-mono text-xs text-muted">{enabled} 个已启用 · {total} / {limit}</span></header>"#
    );
    if panel.entries.is_empty() {
        html += &blank("package-open", "还没有安装第三方插件", "");
    } else {
        html += r#"<div class="ledger">"#;
        for entry in &panel.entries {
            html += &row(ctx, panel.revision, entry);
        }
        html += "</div>";
    }
    html + "</section>"
}

fn row(ctx: &Context, revision: u64, info: &Info) -> String {
    let (state, tone, label, toggle, style) = if info.enabled {
        ("enabled", "status-ok", "已启用", "disable", "sm secondary")
    } else {
        ("disabled", "status-off", "已停用", "enable", "sm")
    };
    let id = esc(&info.id);
    let button = |action, variant| {
        let attrs = format!(r#"type="submit" aria-describedby="name-{id}""#);
        form(
            ctx,
            revision,
            &info.id,
            action,
            "",
            &btn(&attrs, plugins::action_label(action), "", variant),
        )
    };
    let mut actions = button(toggle, style);
    if info.enabled {
        actions += &button("restart", "sm secondary");
        if info.grants.iter().any(|g| g == "admin.page") {
            actions += &btn(
                &format!(r#"href="{PATH}/{id}" data-admin-page aria-describedby="name-{id}""#),
                "插件页面",
                "arrow-right",
                "sm",
            );
        }
    }
    let confirm = format!(
        r#"<label class="flex items-start gap-2 text-sm leading-6">
        <input class="mt-1 size-4 shrink-0" type="checkbox" name="confirm" value="1" required>
        <span>确认卸载 <bdi class="break-all font-mono">{id}</bdi>。插件包将从站点移除，恢复时需重新上传。</span>
        </label>"#
    );
    let remove = form(
        ctx,
        revision,
        &info.id,
        "uninstall",
        &confirm,
        &btn(r#"type="submit""#, "确认卸载", "trash-2", "sm danger"),
    );
    format!(
        r#"<article id="package-{id}" data-package-id="{id}" data-version="{}" data-state="{state}" class="scroll-mt-20 py-6 md:px-3">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="min-w-0">{}</div>
          <div class="flex flex-wrap items-center gap-3">
            <span class="status {tone}">{label}</span>{actions}
          </div>
        </div>
        {}{extensions}
        <details data-uninstall class="mt-4">
          <summary class="flex w-fit list-none items-center gap-1 py-1 text-xs text-muted hover:text-body">{}卸载插件</summary>
          <div class="panel mt-3">{remove}</div>
        </details></article>"#,
        esc(&info.version),
        identity(info, None),
        metadata(info),
        icon("trash-2", "size-3.5"),
        extensions = if info.api == 2 {
            permissions(ctx, revision, info)
        } else {
            String::new()
        }
    )
}

fn form(ctx: &Context, revision: u64, id: &str, action: &str, extra: &str, submit: &str) -> String {
    let action = esc(action);
    format!(
        r#"<form method="post" action="{PATH}" data-action="{action}" class="flex flex-wrap items-center gap-4">
        <input type="hidden" name="_csrf" value="{}">
        <input type="hidden" name="id" value="{}">
        <input type="hidden" name="revision" value="{revision}">
        <input type="hidden" name="action" value="{action}">{extra}{submit}</form>"#,
        esc(&ctx.csrf),
        esc(id)
    )
}

// Preview and management share the same controls. A checked box always
// represents a grant made by the administrator, never a manifest default.
fn grant_fields(info: &Info) -> String {
    if info.permissions.is_empty() {
        return r#"<p class="text-sm text-muted">API 2 · 未申请扩展权限</p>"#.into();
    }
    let mut fields = String::from(
        r#"<fieldset class="w-full min-w-0">
        <legend class="text-sm font-medium">申请的权限</legend>
        <p class="mt-1 text-sm leading-relaxed text-muted">只授予勾选的权限。取消勾选并保存即可撤销授权。</p>
        <div class="ledger mt-4">"#,
    );
    for permission in &info.permissions {
        let (field, label, note) = match permission.as_str() {
            "data.site" => ("grant_site", "读取站点信息", "仅限公开的站点名称和简介。"),
            "data.posts" => (
                "grant_posts",
                "读取最新文章",
                "仅限最近 5 篇公开文章的标题和路径。",
            ),
            "ui.components" => (
                "grant_components",
                "展示自定义组件",
                "使用站点提供的组件展示内容，不能插入任意 HTML 或脚本。",
            ),
            "admin.page" => (
                "grant_admin",
                "添加后台页面",
                "仅超级管理员可从插件列表打开此页面。",
            ),
            "events.posts" => (
                "grant_event_posts",
                "订阅文章变更",
                "接收文章变更通知，可能包含文章编号，不含正文。",
            ),
            "events.comments" => (
                "grant_event_comments",
                "订阅新评论",
                "包含评论和文章编号、审核状态，涵盖后台回复，不含评论内容。",
            ),
            "events.links" => (
                "grant_event_links",
                "订阅友链申请",
                "接收新申请通知，不含申请内容。",
            ),
            _ => continue,
        };
        let checked = if info.grants.contains(permission) {
            " checked"
        } else {
            ""
        };
        let key = esc(permission);
        let _ = write!(
            fields,
            r#"<label data-permission="{key}" class="flex cursor-pointer items-start gap-3 py-4 text-sm leading-6">
            <input class="mt-1 size-4 shrink-0" type="checkbox" name="{field}" value="1" autocomplete="off"{checked}>
            <span class="min-w-0"><span class="flex flex-wrap items-baseline gap-x-3 font-medium">{label}
            <span class="break-all font-mono text-xs text-muted">{key}</span></span>
            <span class="block text-muted">{note}</span></span></label>"#
        );
    }
    fields + "</div></fieldset>"
}

fn permissions(ctx: &Context, revision: u64, info: &Info) -> String {
    if info.permissions.is_empty() {
        return format!(r#"<div class="mt-4">{}</div>"#, grant_fields(info));
    }
    let controls = form(
        ctx,
        revision,
        &info.id,
        "permissions",
        &grant_fields(info),
        &btn(r#"type="submit""#, "保存权限", "check", "sm"),
    );
    let mut html = format!(
        r#"<details data-permissions class="group mt-4">
        <summary aria-describedby="name-{}" class="flex w-fit list-none items-center gap-2 py-1 text-sm hover:text-body">
          {}管理权限<span class="text-xs text-muted">已授权 {} / {} · API 2</span>{}
        </summary>
        <div class="panel mt-3">{controls}</div></details>"#,
        esc(&info.id),
        icon16("shield-check"),
        info.grants.len(),
        info.permissions.len(),
        icon("chevron-down", "size-3.5 group-open:rotate-180"),
    );
    if info.permissions.iter().any(|p| p.starts_with("events.")) {
        html += &events(info);
    }
    html
}

fn events(info: &Info) -> String {
    let mut html = format!(
        r#"<details data-events class="group mt-3">
        <summary aria-describedby="name-{}" class="flex w-fit list-none items-center gap-2 py-1 text-sm hover:text-body">
          {}事件记录<span class="text-xs text-muted">最近 {} 条</span>{}
        </summary><div class="panel mt-3">"#,
        esc(&info.id),
        icon16("history"),
        info.events.len(),
        icon("chevron-down", "size-3.5 group-open:rotate-180"),
    );
    if info.events.is_empty() {
        let hint = if !info.enabled {
            "插件已停用，暂不接收事件。"
        } else if !info.grants.iter().any(|g| g.starts_with("events.")) {
            "尚未授权事件订阅。请在「管理权限」中选择要接收的事件。"
        } else {
            "尚未收到事件。"
        };
        return html + r#"<p class="text-sm text-muted">"# + hint + "</p></div></details>";
    }
    html += r#"<p class="mb-4 text-sm leading-relaxed text-muted">仅保留最近 10 条记录。保存权限、升级、停用或重启此插件都会清空记录。</p><ol class="ledger">"#;
    for event in &info.events {
        let label = match event.topic.as_str() {
            "posts.changed" => "文章变更",
            "comments.created" => "新评论",
            "links.submitted" => "友链申请",
            _ => "事件",
        };
        let (tone, status) = if event.ok {
            ("status-ok", "已处理")
        } else {
            ("status-bad", "处理失败")
        };
        let _ = write!(
            html,
            r#"<li data-topic="{}" class="py-4 text-sm">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{label}</span><span class="status {tone}">{status}</span>
            <span class="break-all font-mono text-xs text-muted">{}</span></div>
            <p class="mt-2 whitespace-pre-wrap leading-relaxed text-muted [overflow-wrap:anywhere]">{}</p></li>"#,
            esc(&event.topic),
            esc(&event.at),
            esc(&event.text)
        );
    }
    html + "</ol></div></details>"
}

fn identity(info: &Info, previous: Option<&str>) -> String {
    let before = previous
        .map(|v| format!(r#"<span class="text-muted">v{} → </span>"#, esc(v)))
        .unwrap_or_default();
    let id = esc(&info.id);
    format!(
        r#"<div class="flex items-center gap-3">
        <span class="grid size-10 shrink-0 place-items-center rounded-full border border-hairline">{}</span>
        <div class="min-w-0">
        <h3 id="name-{id}" class="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-serif text-lg">
        <bdi class="break-all">{}</bdi><span class="break-all font-mono text-xs">{before}v{}</span></h3>
        <p class="mt-1 break-all font-mono text-xs text-muted">{id}</p></div></div>"#,
        icon("package", "size-5"),
        esc(&info.name),
        esc(&info.version)
    )
}

fn metadata(info: &Info) -> String {
    let slot = match info.slot.as_str() {
        "none" => "不在前台展示",
        "home.after-hero" => "首页首屏下方",
        "article.before-content" => "文章正文前",
        "article.after-content" => "文章正文后",
        "article.after-article" => "文章页底部",
        _ => "其他位置",
    };
    let list = |items: &[String]| {
        if items.is_empty() {
            return "无".to_owned();
        }
        items.iter().map(|id| {
            let (path, kind) = if id.starts_with("ext.") {
                (PATH, "package")
            } else {
                (plugins::PATH, "plugin")
            };
            let id = esc(id);
            format!(r#"<a href="{path}#{kind}-{id}" target="_blank" rel="noopener" class="link-line mr-3 inline-block max-w-full font-mono text-xs">{id}</a>"#)
        }).collect()
    };
    format!(
        r#"<dl class="mt-5 grid min-w-0 gap-x-5 gap-y-4 text-sm sm:grid-cols-2">
        <div><dt class="field-label">展示位置</dt><dd>{slot} <span class="break-all font-mono text-xs text-muted">{}</span></dd></div>
        <div><dt class="field-label">模块大小</dt><dd class="font-mono text-xs">{} B</dd></div>
        <div><dt class="field-label">依赖插件</dt><dd class="break-all" data-requires>{}</dd></div>
        <div><dt class="field-label">依赖此插件</dt><dd class="break-all" data-dependents>{}</dd></div>
        <div class="min-w-0 sm:col-span-2"><dt class="field-label">插件包 SHA-256</dt>
        <dd class="break-all font-mono text-xs leading-relaxed text-muted" data-digest>{}</dd></div></dl>"#,
        esc(&info.slot),
        info.bytes,
        list(&info.requires),
        list(&info.dependents),
        esc(&info.digest)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Info {
        let mut info = Info::default();
        info.id = "ext.sample".into();
        info.name = r#"<em>笔记</em> "&"#.into();
        info.version = "2.0.0".into();
        info.slot = "article.after-content".into();
        info.requires = vec!["comments".into()];
        info.dependents = vec!["ext.reader".into()];
        info.digest = "a".repeat(64);
        info.enabled = true;
        info.bytes = 123;
        info.api = 1;
        info
    }

    #[test]
    fn untrusted_names_are_plain_text_and_dependencies_link_to_their_owner() {
        let info = sample();
        let title = identity(&info, Some("1.0.0"));
        assert!(!title.contains("<em>"));
        assert!(title.contains("&lt;em&gt;笔记&lt;/em&gt; &quot;&amp;"));
        assert!(title.contains("v1.0.0") && title.contains("v2.0.0"));
        let data = metadata(&info);
        assert!(data.contains("href=\"/admin/plugins#plugin-comments\""));
        assert!(data.contains("href=\"/admin/plugins/packages#package-ext.reader\""));
        assert!(data.contains(&info.digest));
    }

    #[test]
    fn permission_form_only_preselects_existing_grants_in_the_request() {
        let mut info = sample();
        info.api = 2;
        info.permissions = vec!["data.posts".into(), "admin.page".into()];
        let fresh = grant_fields(&info);
        assert_eq!(fresh.matches(r#"type="checkbox""#).count(), 2);
        assert!(!fresh.contains(" checked"));

        info.grants = vec!["data.posts".into(), "events.comments".into()];
        let upgrade = grant_fields(&info);
        let checked: Vec<_> = upgrade
            .lines()
            .filter(|line| line.contains(" checked"))
            .collect();
        assert_eq!(checked.len(), 1);
        assert!(checked[0].contains(r#"name="grant_posts""#));
        assert!(upgrade.contains(r#"name="grant_admin""#));
        assert!(!upgrade.contains("grant_event_comments"));
    }

    #[test]
    fn receipt_text_is_escaped_even_for_plugins_with_components() {
        let mut info = sample();
        info.api = 2;
        info.grants = vec!["ui.components".into(), "events.comments".into()];
        info.events.push(registry::Receipt {
            topic: "comments.created".into(),
            at: "2026-12-25 12:00".into(),
            text: "<b>unsafe</b>".into(),
            ok: true,
        });
        let log = events(&info);
        assert!(log.contains(r#"data-topic="comments.created""#));
        assert!(log.contains("&lt;b&gt;unsafe&lt;/b&gt;"));
        assert!(!log.contains("<b>"));
    }
}
