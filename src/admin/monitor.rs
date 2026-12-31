use super::*;
use crate::plugins::monitor::{Row, resources};
use ui::*;

pub(super) const PATH: &str = "/admin/plugins/monitor";
pub(super) const TITLE: &str = "运行监控";

async fn rows(s: &AppState) -> Result<Vec<Row>> {
    let mut rows = s.manager.upgrade().ok_or_else(Error::internal)?.metrics();
    for r in &mut rows {
        if r.status.native {
            r.status.name = plugins::description(&r.status.id).0.into();
        }
    }
    Ok(resources(rows).await)
}

pub(super) async fn api(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Json<Vec<Row>>> {
    ensure_admin(&ctx)?;
    Ok(Json(rows(&s).await?))
}

pub(super) async fn page(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Response> {
    ensure_admin(&ctx)?;
    let (rows, counts) = tokio::try_join!(rows(&s), read::badges(&s, ctx.modules))?;
    let mut body = heading(
        "插件管理",
        TITLE,
        "当前主机的独立进程。CPU 按单核计算，耗时包括进程通信。调用统计随进程重置，重启记录保留至主站重启。",
        &(btn(
            r#"href="/admin/plugins""#,
            "插件管理",
            "arrow-left",
            "secondary",
        ) + &btn(r#"href="/admin/plugins/monitor""#, "刷新", "refresh-cw", "")),
    );
    for r in rows {
        let s = r.status;
        let label = match r.state {
            "healthy" => "运行中",
            "disabled" => "已停用",
            "isolated" => "已隔离",
            "open" => "熔断中",
            "backoff" => "退避中",
            _ => "恢复观察中",
        };
        let pid = s.pid.map_or_else(|| "—".into(), |n| n.to_string());
        let cpu = r.cpu_pct.map_or_else(|| "—".into(), |n| format!("{n:.1}%"));
        let rss = r
            .rss_bytes
            .map_or_else(|| "—".into(), |n| format!("{:.1} MiB", n as f64 / 1048576.));
        let delay = r
            .retry_ms
            .map_or_else(String::new, |n| format!(" · {} 秒后重试", n.div_ceil(1000)));
        body += &format!(
            r#"<section class="panel mb-4" data-plugin-id="{}" data-health="{}"><header class="flex flex-wrap justify-between gap-2"><h2 class="font-serif text-xl">{}</h2><span class="text-sm">{label}{delay}</span></header>
        <p class="text-muted text-xs mt-2">{} · PID {pid}</p>
        <p class="mt-4 text-sm">CPU {cpu}　常驻内存 {rss}　调用 {} 次　调用错误 {} 次</p>
        <p class="mt-2 text-sm">响应耗时　最近 {:.2} ms　平均 {:.2} ms　最长 {:.2} ms</p>
        <p class="mt-2 text-sm">故障 {} 次　自动尝试 {} 次　成功重启 {} 次</p>"#,
            esc(&s.id),
            r.state,
            esc(&s.name),
            esc(&s.id),
            s.calls,
            s.errors,
            s.last_us as f64 / 1000.,
            s.avg_us as f64 / 1000.,
            s.peak_us as f64 / 1000.,
            r.failures,
            r.attempts,
            r.restarts
        );
        if let Some(reason) = r.last_fault {
            body += &format!(
                r#"<p class="mt-2 text-sm text-muted">最近故障　{}</p>"#,
                esc(&reason)
            );
        }
        body += "</section>";
    }
    Ok(document(
        &ctx,
        TITLE,
        &shell::frame(&ctx, PATH, TITLE, &body, counts),
    ))
}
