use super::*;
use crate::plugins::manager::{self, Command, Entry, Panel, Record};
use axum::{
    Form,
    extract::rejection::FormRejection,
    response::{IntoResponse, Redirect},
};
use ui::*;

pub(super) const PATH: &str = "/admin/plugins";
pub(super) const TITLE: &str = "插件管理";

pub(super) async fn page(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    Query(query): Query<Params>,
) -> Result<Response> {
    ensure_admin(&ctx)?;
    let changed = query.get("changed").and_then(|r| r.parse().ok());
    render(&s, &ctx, changed, None).await
}

pub(super) async fn change(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    input: std::result::Result<Form<Command>, FormRejection>,
) -> Result<Response> {
    let user_id = admin_id(&ctx)?;
    let Form(command) = input.map_err(|_| bad("请检查插件名称、操作和配置版本"))?;
    let target = format!(
        "{PATH}?changed={}#plugin-{}",
        command.revision.saturating_add(1),
        command.id
    );
    match manager::change(&s, command, user_id).await {
        Ok(_) => Ok(Redirect::to(&target).into_response()),
        Err(err) if err.status.is_client_error() => render(&s, &ctx, None, Some(err)).await,
        Err(err) => Err(err),
    }
}

async fn render(
    s: &AppState,
    ctx: &Context,
    changed: Option<u64>,
    error: Option<Error>,
) -> Result<Response> {
    let (panel, counts) = tokio::try_join!(manager::panel(s), read::badges(s, ctx.modules))?;
    let mut actions = btn(
        r##"href="#plugin-history""##,
        "操作记录",
        "history",
        "secondary",
    );
    actions += &btn(
        &format!(r#"href="{}""#, monitor::PATH),
        monitor::TITLE,
        "activity",
        "secondary",
    );
    actions += &btn(
        &format!(r#"href="{}""#, packages::PATH),
        if s.packages.is_empty() {
            "安装第三方插件"
        } else {
            packages::TITLE
        },
        "package",
        "",
    );
    let mut body = heading(
        "系统",
        TITLE,
        "更改会应用到全站。停用插件后，已有内容和配置都会保留。",
        &actions,
    );
    if let Some(err) = &error {
        body += &format!(
            r#"<p role="alert" class="panel mb-8 text-sm text-[var(--danger)]">{}</p>"#,
            esc(&err.message)
        );
    }
    let last = panel
        .history
        .first()
        .filter(|r| Some(r.revision) == changed);
    for (system, title) in [(false, "可选插件"), (true, "系统插件")] {
        let entries = panel.entries.iter().filter(|e| e.system == system);
        let total = entries.clone().count();
        let enabled = entries.clone().filter(|e| e.enabled).count();
        body += &format!(
            r#"<section aria-label="{title}" class="mb-12">
            <header class="mb-4 flex items-center justify-between gap-2">
            <h2 class="font-serif text-xl">{title}</h2>
            <span class="font-mono text-xs text-muted">{enabled} / {total} 已启用</span></header>
            <div class="ledger">"#
        );
        for entry in entries {
            body += &row(ctx, &panel, entry, last.filter(|r| r.id == entry.plugin.id));
        }
        body += "</div></section>";
    }
    body += &history(&panel.history);
    let full = shell::frame(ctx, PATH, TITLE, &body, counts);
    let mut response = document(ctx, TITLE, &full);
    if let Some(err) = error {
        *response.status_mut() = err.status;
    }
    Ok(response)
}

pub(super) fn description(id: &str) -> (&str, &str, &str) {
    match id {
        "comments" => ("评论", "message-square", "文章评论、个人评论记录和后台审核"),
        "gallery" => ("相册", "image", "影像页、照片浏览和相册管理"),
        "links" => ("友链", "link-2", "展示友链，接收并审核友链申请"),
        "toolbox" => ("工具箱", "wrench", "在关于页展示工具，管理工具和分类"),
        "article.copy-code" => ("代码复制", "copy", "在文章代码块中显示复制按钮"),
        "article.related" => ("相关推荐", "book-open", "在文章末尾推荐其他文章"),
        "cache" => ("缓存", "layers", "内容更新后清理本机缓存"),
        "content" => ("内容服务", "files", "内容查询、预览和导出"),
        "site" => (
            "网站前台",
            "panels-top-left",
            "渲染前台页面、文章与搜索结果",
        ),
        "account" => ("账号", "users", "登录、会话、个人中心和上传"),
        "admin" => ("管理后台", "layout-dashboard", "后台页面和管理接口"),
        "syndication" => ("订阅与索引", "rss", "订阅源、站点地图和分享图"),
        "search.postgres" => ("站内搜索", "search", "使用 PostgreSQL 检索站点内容"),
        _ => (id, "blocks", "内置插件"),
    }
}

pub(super) fn action_label(action: &str) -> &'static str {
    match action {
        "enable" => "启用",
        "disable" => "停用",
        "restart" => "重启",
        "configure" => "保存配置",
        "reset" => "恢复默认配置",
        "install" => "安装",
        "upgrade" => "升级",
        "rollback" => "回退",
        "permissions" => "更新权限",
        "uninstall" => "卸载",
        _ => "更新",
    }
}

fn row(ctx: &Context, panel: &Panel, entry: &Entry, last: Option<&Record>) -> String {
    let p = entry.plugin;
    let id = esc(p.id);
    let (name, symbol, summary) = description(p.id);
    let worker = if entry.quarantined {
        r#" data-worker="quarantined""#
    } else {
        ""
    };
    let (state, tone, label) = if entry.quarantined {
        ("enabled", "status-off", "进程已隔离，请重启")
    } else if entry.enabled {
        ("enabled", "status-ok", "已启用")
    } else {
        ("disabled", "status-off", "已停用")
    };
    let form = |action, input: &str, variant| {
        let submit = btn(
            &format!(r#"type="submit" aria-describedby="title-{id}""#),
            action_label(action),
            "",
            variant,
        );
        format!(
            r#"<form method="post" action="{PATH}" data-action="{action}" class="flex flex-wrap items-end gap-3">
            <input type="hidden" name="_csrf" value="{}">
            <input type="hidden" name="id" value="{id}">
            <input type="hidden" name="revision" value="{}">
            <input type="hidden" name="action" value="{action}">{input}{submit}</form>"#,
            esc(&ctx.csrf),
            panel.revision
        )
    };
    let mut details = String::new();
    let toggle = if let Some(lock) = entry.lock {
        format!(
            r#"<span class="inline-flex items-center gap-1.5 text-xs text-muted">{}{}</span>"#,
            icon("lock-keyhole", "size-3.5"),
            esc(lock)
        )
    } else {
        if let Some(field) = entry.field {
            let attrs = if field.numeric {
                format!(r#"type="number" min="1" max="{}" step="1""#, field.max)
            } else {
                format!(r#"type="text" maxlength="{}""#, field.max)
            };
            let input = format!(
                r#"<label class="min-w-40 flex-1"><span class="field-label">{}</span>
                <input class="field" name="value" value="{}" placeholder="{}" required {attrs}></label>"#,
                esc(field.label),
                esc(&entry.value),
                esc(field.default)
            );
            details += &form("configure", &input, "sm");
        }
        let mut actions = String::new();
        if entry.custom {
            actions += &form("reset", "", "sm secondary");
        }
        if entry.enabled {
            actions += &form("restart", "", "sm secondary");
            let settings = match p.id {
                "comments" => "评论与审核设置",
                "links" => "友链申请设置",
                _ => "",
            };
            if !settings.is_empty() {
                actions += &btn(
                    r#"href="/admin/settings""#,
                    settings,
                    "arrow-up-right",
                    "sm ghost",
                );
            }
        }
        if !actions.is_empty() {
            details +=
                &format!(r#"<div class="flex flex-wrap items-center gap-2">{actions}</div>"#);
        }
        if entry.enabled {
            form("disable", "", "sm secondary")
        } else {
            form("enable", "", "sm")
        }
    };
    let notice = last.map(|event| {
        let message = match event.action.as_str() {
            "configure" => "配置已保存",
            "reset" => "已恢复默认配置",
            "restart" => "已重启",
            _ => "操作成功",
        };
        format!(
            r#"<span role="status" class="inline-flex items-center gap-1 text-xs text-accent">{}{message}</span>"#,
            icon16("check")
        )
    }).unwrap_or_default();
    let more = if entry.lock.is_some() {
        "依赖关系"
    } else {
        "配置与依赖"
    };
    let custom = if entry.custom { " · 已自定义" } else { "" };
    format!(
        r#"<article id="plugin-{id}" data-plugin-id="{id}" data-state="{state}"{worker} aria-labelledby="title-{id}" class="scroll-mt-20 py-5 md:px-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-3">
            <span class="grid size-10 shrink-0 place-items-center rounded-full bg-subtle">{}</span>
            <div class="min-w-0"><div class="flex flex-wrap items-center gap-3">
            <h3 id="title-{id}" class="font-serif text-lg">{}</h3><span class="status {tone}">{label}</span>{notice}</div>
            <p class="mt-0.5 break-all font-mono text-xs text-faint">{id}</p></div>
          </div>{toggle}
        </div>
        <p class="mt-2 text-sm text-muted sm:ml-[3.25rem]">{summary}</p>
        <details class="group mt-2 sm:ml-[3.25rem]">
          <summary aria-describedby="title-{id}" class="flex w-fit list-none items-center gap-2 py-1 text-xs text-muted hover:text-body">{more}{custom}
            {}</summary>
          <div class="panel mt-3 space-y-5">{details}
            <div class="space-y-3 text-xs text-muted">
            <p class="font-mono">v{} · API {}</p>
            <div data-requires>依赖插件　{}</div>
            <div data-dependents>依赖此插件　{}</div>
            </div>
          </div>
        </details></article>"#,
        icon(symbol, "size-5"),
        esc(name),
        icon("chevron-down", "size-3.5 group-open:rotate-180"),
        esc(p.version),
        p.api,
        links(p.requires),
        links(&entry.dependents)
    )
}

fn links(ids: &[impl AsRef<str>]) -> String {
    if ids.is_empty() {
        return "无".to_owned();
    }
    ids.iter().map(|id| {
        let id = id.as_ref();
        if id.starts_with("ext.") {
            return format!(
                r#"<a href="{}#package-{}" class="link-line mr-3 inline-block max-w-full break-all py-1 text-body">{}</a>"#,
                packages::PATH, esc(id), esc(id)
            );
        }
        format!(
            r##"<a href="#plugin-{}" class="link-line mr-3 inline-block py-1 text-body">{}</a>"##,
            esc(id), esc(description(id).0)
        )
    }).collect()
}

pub(super) fn history(records: &[Record]) -> String {
    let mut html = String::from(
        r#"<section class="scroll-mt-20" id="plugin-history">
        <h2 class="mb-4 font-serif text-xl">操作记录</h2>"#,
    );
    if records.is_empty() {
        return html + r#"<p class="ledger-empty">还没有插件操作记录</p></section>"#;
    }
    html += r#"<ol class="ledger">"#;
    for record in records {
        let id = esc(&record.id);
        let target = if record.id.starts_with("ext.") {
            // Retain the identifier even after uninstall, without a broken link.
            format!(r#"<bdi class="mr-3 break-all font-mono text-xs">{id}</bdi>"#)
        } else {
            format!(
                r##"<a href="#plugin-{id}" class="link-line mr-3">{}</a>"##,
                esc(description(&record.id).0)
            )
        };
        html += &format!(
            r##"<li data-revision="{}" data-event="{}" data-id="{id}" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4 text-sm">
            <p>{target}{}</p>
            <p class="font-mono text-xs text-muted">{} · {}</p></li>"##,
            record.revision,
            esc(&record.action),
            action_label(&record.action),
            if record.actor == 0 {
                "自动恢复".to_owned()
            } else {
                format!("管理员 #{}", record.actor)
            },
            esc(&record.at)
        );
    }
    html + "</ol></section>"
}
