use crate::{Error, Result, esc};
use axum::http::StatusCode;
use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor, message::header::ContentType,
    transport::smtp::authentication::Credentials,
};
use std::{env, sync::LazyLock, time::Duration};

struct Mailer {
    from: String,
    smtp: AsyncSmtpTransport<Tokio1Executor>,
}

fn configure() -> Option<Mailer> {
    let host = env::var("SMTP_HOST").ok()?;
    let from = env::var("SMTP_USER").ok()?;
    let password = env::var("SMTP_PASS").ok()?;
    if host.trim().is_empty() || from.trim().is_empty() || password.is_empty() {
        return None;
    }
    let port = env::var("SMTP_PORT")
        .ok()
        .and_then(|p| p.parse::<u16>().ok())
        .unwrap_or(465);
    let builder = if port == 465 {
        AsyncSmtpTransport::<Tokio1Executor>::relay(host.trim())
    } else {
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(host.trim())
    }
    .ok()?;
    let smtp = builder
        .port(port)
        .timeout(Some(Duration::from_secs(12)))
        .credentials(Credentials::new(from.clone(), password))
        .build();
    Some(Mailer { from, smtp })
}

static MAIL: LazyLock<Option<Mailer>> = LazyLock::new(configure);

async fn send(recipient: &str, subject: &str, html: String) -> Result<()> {
    let client = MAIL.as_ref().ok_or_else(|| {
        Error::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "邮件服务未配置，无法发送验证码",
        )
    })?;
    let invalid = || Error::new(StatusCode::BAD_GATEWAY, "邮件发送失败，请稍后重试");
    let message = Message::builder()
        .from(client.from.parse().map_err(|_| invalid())?)
        .to(recipient.parse().map_err(|_| invalid())?)
        .subject(subject.replace(['\r', '\n'], " "))
        .header(ContentType::TEXT_HTML)
        .body(html)
        .map_err(|_| invalid())?;
    tokio::time::timeout(Duration::from_secs(15), client.smtp.send(message))
        .await
        .map_err(|_| invalid())?
        .map_err(|_| invalid())?;
    Ok(())
}

pub async fn code(email: &str, site: &str, code: &str, production: bool) -> Result<()> {
    if !production && MAIL.is_none() {
        println!("  [auth] {email} 的登录验证码：{code}");
        return Ok(());
    }
    let body = format!(
        r#"<div style="font-family:system-ui,sans-serif;background:#f7f5ef;color:#141413;padding:32px;max-width:480px;margin:auto">
        <p style="font:12px monospace;letter-spacing:.14em">{} · 身份验证</p>
        <h1 style="font:26px serif">你的登录验证码</h1>
        <div style="padding:24px;text-align:center;background:white;border-radius:12px;font:38px monospace;letter-spacing:10px">{code}</div>
        <p>验证码在 10 分钟内有效，最多可尝试 5 次。请勿向任何人透露此验证码。</p>
        <p>如果这不是你的操作，忽略这封邮件就好。</p></div>"#,
        esc(site)
    );
    send(email, &format!("{code} 是你的登录验证码 · {site}"), body).await
}

pub fn notify(email: &str, subject: String, body: String) {
    if MAIL.is_none() {
        return;
    }
    let email = if email.trim().is_empty() {
        env::var("NOTIFY_EMAIL")
            .unwrap_or_default()
            .trim()
            .to_owned()
    } else {
        email.trim().to_owned()
    };
    if email.is_empty() {
        return;
    }
    tokio::spawn(async move {
        if send(&email, &subject, body).await.is_err() {
            tracing::warn!("站点通知邮件发送失败");
        }
    });
}
