use super::{
    crypto::{digest, hmac, ip_hash, random},
    forms, limited, mail,
};
use crate::{AppState, Context, Error, Result};
use axum::{
    Extension, Json,
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Redirect, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, Utc};
use rand::{Rng, rngs::OsRng};
use serde_json::{Value, json};
use subtle::ConstantTimeEq;

pub const COOKIE: &str = "mjx_session";
const TTL: u32 = 30 * 24 * 3600;

fn cookie(token: &str, production: bool) -> String {
    let age = if token.is_empty() { 0 } else { TTL };
    let secure = if production { "; Secure" } else { "" };
    format!("{COOKIE}={token}; Path=/; Max-Age={age}; HttpOnly; SameSite=Lax{secure}")
}

pub async fn resolve(s: &AppState, token: &str) -> Result<Option<Value>> {
    if token.len() != 43
        || !token
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
    {
        return Ok(None);
    }
    let row: Option<(Value, i32, bool)> = sqlx::query_as(
        "SELECT json_build_object('id',u.id,'name',u.name,'email',u.email,'avatar',u.avatar,'role',u.role),
                s.id,s.last_seen_at < now() - interval '1 day'
         FROM sessions s JOIN users u ON u.id=s.user_id
         WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()"
    ).bind(digest(token)).fetch_optional(&s.db).await?;
    let Some((user, id, stale)) = row else {
        return Ok(None);
    };
    if stale {
        let pool = s.db.clone();
        tokio::spawn(async move {
            let _ = sqlx::query(
                "UPDATE sessions SET last_seen_at=now()
                WHERE id=$1 AND last_seen_at < now() - interval '1 day'",
            )
            .bind(id)
            .execute(&pool)
            .await;
        });
    }
    Ok(Some(user))
}

pub async fn session(Extension(ctx): Extension<Context>) -> Json<Value> {
    Json(json!({"user": ctx.user}))
}

pub async fn logout(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    headers: HeaderMap,
) -> Result<Response> {
    if let Some(token) = ctx.token.as_deref() {
        sqlx::query(
            "UPDATE sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL",
        )
        .bind(digest(token))
        .execute(&s.db)
        .await?;
    }
    let mut response = forms::respond(&headers, json!({"ok": true}), "/");
    response.headers_mut().insert(
        header::SET_COOKIE,
        cookie("", s.production).parse().expect("static cookie"),
    );
    Ok(response)
}

pub async fn send_code(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>> {
    let body = forms::parse(&headers, &body)?;
    let email = forms::email(&body, "email")?;
    deliver(&s, &ctx, &email).await?;
    Ok(Json(
        json!({"ok":true, "message":"验证码已发送，10 分钟内有效", "expiresInMinutes":10}),
    ))
}

pub(super) async fn deliver(s: &AppState, ctx: &Context, email: &str) -> Result<()> {
    let ip = ip_hash(&ctx.ip, &s.secret);
    if !s.allow(&format!("code:ip:{ip}"), 8, 600).await {
        return Err(limited("请求太频繁了，稍后再试"));
    }

    // 同一邮箱的发码操作串行。邮件发送失败会回滚，之前的验证码仍可用。
    let mut tx = s.db.begin().await?;
    let ready: bool = sqlx::query_scalar(
        "SELECT pg_try_advisory_xact_lock(913378, hashtext($1)) AND NOT EXISTS(
             SELECT 1 FROM email_codes WHERE email=$1 AND created_at > now() - interval '60 seconds')"
    ).bind(email).fetch_one(&mut *tx).await?;
    if !ready {
        return Err(limited("验证码已发送，请 60 秒后再试"));
    }
    let code = format!("{:06}", OsRng.gen_range(0..1_000_000));
    let hash = hex::encode(hmac(s.secret.as_bytes(), &format!("{email}:{code}")));
    sqlx::query("UPDATE email_codes SET consumed_at=now() WHERE email=$1 AND consumed_at IS NULL")
        .bind(email)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO email_codes(email,code_hash,ip_hash,expires_at)
                 VALUES($1,$2,$3,now()+interval '10 minutes')",
    )
    .bind(email)
    .bind(hash)
    .bind(ip)
    .execute(&mut *tx)
    .await?;
    let site = ctx.settings["siteName"].as_str().unwrap_or_default();
    mail::code(email, site, &code, s.production).await?;
    tx.commit().await?;
    Ok(())
}

pub async fn verify_code(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response> {
    let data = forms::parse(&headers, &body)?;
    verify(&s, &ctx, &headers, &data, None).await
}

pub(super) async fn verify(
    s: &AppState,
    ctx: &Context,
    headers: &HeaderMap,
    data: &Value,
    redirect: Option<&str>,
) -> Result<Response> {
    let email = forms::email(data, "email")?;
    let code = forms::string(data, "code", 6, 6, "验证码是 6 位数字")?;
    if !code.bytes().all(|c| c.is_ascii_digit()) {
        return Err(Error::bad_request("验证码是 6 位数字"));
    }
    let ip = ip_hash(&ctx.ip, &s.secret);
    if !s.allow(&format!("verify:{ip}"), 10, 600).await {
        return Err(limited("尝试次数过多，请稍后再试"));
    }

    // 行锁覆盖次数判断、一次性消费与建号，避免并发重复登录。
    let mut tx = s.db.begin().await?;
    let invalid = |msg: &str| Error::new(StatusCode::UNAUTHORIZED, msg);
    let (id, stored, expired, attempts): (i32, String, bool, i32) = sqlx::query_as(
        "SELECT id,code_hash,expires_at<=now(),attempts FROM email_codes
         WHERE email=$1 AND consumed_at IS NULL FOR UPDATE",
    )
    .bind(&email)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| invalid("请先获取验证码"))?;
    if expired {
        return Err(invalid("验证码已过期，请重新获取"));
    }
    if attempts >= 5 {
        return Err(invalid("错误次数过多，请重新获取验证码"));
    }
    let expected = hex::encode(hmac(s.secret.as_bytes(), &format!("{email}:{code}")));
    if !bool::from(expected.as_bytes().ct_eq(stored.as_bytes())) {
        sqlx::query("UPDATE email_codes SET attempts=attempts+1 WHERE id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        return Err(invalid("验证码不对"));
    }
    sqlx::query("UPDATE email_codes SET consumed_at=now() WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    let (user_id, user, created) = login_user(&mut tx, &email, s.production).await?;
    let token = URL_SAFE_NO_PAD.encode(random::<32>());
    let expires: DateTime<Utc> = sqlx::query_scalar(
        "INSERT INTO sessions(user_id,token_hash,user_agent,ip_hash,expires_at)
         VALUES($1,$2,$3,$4,now() + $5 * interval '1 second') RETURNING expires_at",
    )
    .bind(user_id)
    .bind(digest(&token))
    .bind(forms::agent(headers))
    .bind(ip)
    .bind(TTL as f64)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    let pool = s.db.clone();
    tokio::spawn(async move {
        let _ = sqlx::query("DELETE FROM sessions WHERE expires_at<=now()")
            .execute(&pool)
            .await;
        let _ = sqlx::query("DELETE FROM email_codes WHERE expires_at<now()-interval '1 day'")
            .execute(&pool)
            .await;
    });

    let mut response = if let Some(from) = redirect {
        Redirect::to(forms::from_path(from)).into_response()
    } else {
        let message = if !created {
            "登录成功"
        } else if user["role"] == "super_admin" {
            "欢迎，你已获得超级管理员权限"
        } else {
            "注册成功，欢迎"
        };
        let mut data = json!({"ok":true, "user":user, "created":created,"message":message,"expiresAt":expires});
        if headers.get("x-auth-mode").is_some_and(|v| v == "bearer")
            && !headers.contains_key(header::ORIGIN)
            && !headers.contains_key("sec-fetch-site")
        {
            data["token"] = json!(&token);
        }
        Json(data).into_response()
    };
    response.headers_mut().insert(
        header::SET_COOKIE,
        cookie(&token, s.production)
            .parse()
            .expect("base64url cookie"),
    );
    Ok(response)
}

async fn login_user(
    conn: &mut sqlx::PgConnection,
    email: &str,
    production: bool,
) -> Result<(i32, Value, bool)> {
    let admin = std::env::var("ADMIN_EMAIL")
        .unwrap_or_default()
        .trim()
        .to_lowercase();
    let existing: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users WHERE email=$1)")
        .bind(email)
        .fetch_one(&mut *conn)
        .await?;
    if !existing || admin == email {
        sqlx::query("SELECT pg_advisory_xact_lock(913377)")
            .execute(&mut *conn)
            .await?;
    }
    let name = email.split('@').next().unwrap_or("user");
    let (id, user, created): (i32, Value, bool) = sqlx::query_as(
        "WITH flags AS (SELECT NOT EXISTS(SELECT 1 FROM users WHERE email=$1) AS created,
            (($3 AND NOT EXISTS(SELECT 1 FROM users WHERE role='super_admin'))
            OR ($4 AND NOT EXISTS(SELECT 1 FROM users))) AS promote),
         account AS (
           INSERT INTO users (email,name,role,last_login_at)
           SELECT $1,$2,CASE WHEN promote THEN 'super_admin' ELSE 'user' END::user_role, now() FROM flags
           ON CONFLICT (email) DO UPDATE SET last_login_at=now(),
             role=CASE WHEN EXCLUDED.role='super_admin' THEN EXCLUDED.role ELSE users.role END
           RETURNING id,name,email,role,avatar)
         SELECT id,row_to_json(account),created FROM account CROSS JOIN flags"
    ).bind(email).bind(name).bind(admin == email).bind(!production && admin.is_empty())
        .fetch_one(conn).await?;
    Ok((id, user, created))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cookies_expire_and_are_http_only() {
        let clear = cookie("", true);
        for item in ["Max-Age=0", "Secure", "HttpOnly", "SameSite=Lax", "Path=/"] {
            assert!(clear.contains(item));
        }
        assert!(!cookie("dev", false).contains("; Secure"));
    }
}
