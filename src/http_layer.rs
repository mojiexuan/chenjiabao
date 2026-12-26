use crate::{AppState, Context, Error, Result, account, content, pages};
use axum::{
    body::{Body, to_bytes},
    extract::{ConnectInfo, FromRequest, Multipart, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Redirect, Response},
};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::net::{IpAddr, SocketAddr};
use subtle::ConstantTimeEq;

pub async fn ready(State(s): State<AppState>) -> Result<&'static str> {
    sqlx::query("SELECT 1 FROM users LIMIT 1")
        .execute(&s.db)
        .await?;
    Ok("ready")
}
fn get<'a>(h: &'a HeaderMap, k: &str) -> &'a str {
    h.get(k).and_then(|v| v.to_str().ok()).unwrap_or_default()
}
fn cookie<'a>(headers: &'a HeaderMap, k: &str) -> Option<&'a str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|p| p.trim().split_once('='))
        .find_map(|(name, val)| (name == k && !val.is_empty()).then_some(val))
}
fn client_ip(s: &AppState, req: &Request) -> String {
    let peer = req
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|c| c.0.ip());
    if s.trust_proxy
        && peer.is_some_and(|ip| ip.is_loopback())
        && let Ok(ip) = get(req.headers(), "x-real-ip").parse::<IpAddr>()
    {
        return ip.to_string();
    }
    peer.map_or_else(|| "unknown".into(), |ip| ip.to_string())
}
fn csrf(secret: &str, seed: &str, token: Option<&str>) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("session key");
    mac.update(b"csrf:v1:");
    mac.update(seed.as_bytes());
    mac.update(b":");
    mac.update(token.unwrap_or_default().as_bytes());
    hex::encode(mac.finalize().into_bytes())
}
// The native upload form must work without client scripts or a token in the
// URL. Parse it once, after the admin check, and forward only the file bytes.
async fn extract_package(req: &mut Request) -> Result<Option<String>> {
    use crate::plugins::packages::MAX_PACKAGE_BYTES;
    let bad = || Error::bad_request("请上传一个有效的 ZIP 包");
    let body = to_bytes(std::mem::take(req.body_mut()), MAX_PACKAGE_BYTES + 8192)
        .await
        .map_err(|_| Error::bad_request("ZIP 包过大"))?;
    let incoming = Request::builder()
        .method("POST")
        .header(
            header::CONTENT_TYPE,
            req.headers().get(header::CONTENT_TYPE).ok_or_else(bad)?,
        )
        .body(Body::from(body))
        .map_err(|_| bad())?;
    let mut fields = Multipart::from_request(incoming, &())
        .await
        .map_err(|_| bad())?;
    let (mut token, mut package) = (None, None);
    while let Some(field) = fields.next_field().await.map_err(|_| bad())? {
        match field.name() {
            Some("_csrf") if token.is_none() => {
                token = Some(field.text().await.map_err(|_| bad())?)
            }
            Some("package") if package.is_none() => {
                if !field
                    .file_name()
                    .and_then(|name| name.rsplit_once('.'))
                    .is_some_and(|(stem, ext)| !stem.is_empty() && ext.eq_ignore_ascii_case("zip"))
                {
                    return Err(Error::bad_request("请选择扩展名为 .zip 的文件"));
                }
                let bytes = field.bytes().await.map_err(|_| bad())?;
                if bytes.is_empty() || bytes.len() > MAX_PACKAGE_BYTES {
                    return Err(Error::bad_request("请选择不超过 96 KiB 的 ZIP 包"));
                }
                package = Some(bytes);
            }
            _ => return Err(bad()),
        }
    }
    req.headers_mut().remove(header::CONTENT_LENGTH);
    *req.body_mut() = Body::from(package.ok_or_else(bad)?);
    Ok(token)
}

async fn validate_csrf(req: &mut Request, expected: &str) -> Result<()> {
    let mut supplied = get(req.headers(), "x-csrf-token").to_owned();
    if matches!(
        req.uri().path(),
        "/admin/plugins/packages/preview" | "/admin/themes/packages/upload"
    ) {
        if let Some(token) = extract_package(req).await? {
            supplied = token;
        }
    } else if supplied.is_empty()
        && get(req.headers(), "content-type").starts_with("application/x-www-form-urlencoded")
    {
        let body = to_bytes(std::mem::take(req.body_mut()), 3 << 20)
            .await
            .map_err(|_| Error::bad_request("表单过大"))?;
        supplied = url::form_urlencoded::parse(&body)
            .find(|(k, _)| k == "_csrf")
            .map(|(_, v)| v.into_owned())
            .unwrap_or_default();
        *req.body_mut() = Body::from(body);
    }
    if get(req.headers(), "sec-fetch-site") == "cross-site"
        || !bool::from(expected.as_bytes().ct_eq(supplied.as_bytes()))
    {
        return Err(Error::new(
            StatusCode::FORBIDDEN,
            "页面验证已过期，请刷新后再试",
        ));
    }
    Ok(())
}

pub async fn session(State(s): State<AppState>, mut req: Request, next: Next) -> Result<Response> {
    let path = req.uri().path().to_owned();
    let api = path.starts_with("/api/");
    let write = !matches!(req.method().as_str(), "GET" | "HEAD" | "OPTIONS");
    let admin = path == "/admin" || path.starts_with("/admin/") || path.starts_with("/api/admin/");
    let private = admin || path == "/me" || path == "/api/me" || path.starts_with("/api/me/");
    let browser = !api
        && !path.starts_with("/og/")
        && !matches!(
            path.as_str(),
            "/robots.txt" | "/sitemap.xml" | "/rss.xml" | "/llms.txt" | "/feed.json"
        );
    let h = req.headers();
    let bearer = get(h, "authorization")
        .strip_prefix("Bearer ")
        .filter(|v| !v.is_empty());
    let session_cookie = cookie(h, account::COOKIE);
    let token = bearer.or(session_cookie).map(str::to_owned);
    let cookie_name = if s.production {
        "__Host-mjx_csrf"
    } else {
        "mjx_csrf"
    };
    let old_seed = cookie(h, cookie_name)
        .filter(|v| v.len() == 64 && v.bytes().all(|b| b.is_ascii_hexdigit()));
    let fresh = old_seed.is_none();
    let seed = old_seed
        .map(str::to_owned)
        .unwrap_or_else(|| hex::encode(rand::random::<[u8; 32]>()));
    let csrf = csrf(&s.secret, &seed, token.as_deref());
    let script = api
        && session_cookie.is_none()
        && get(h, "origin").is_empty()
        && get(h, "sec-fetch-site").is_empty()
        && (bearer.is_some() || get(h, "x-auth-mode") == "bearer");
    let ip = client_ip(&s, &req);
    let resolved = match token.as_deref() {
        Some(t) => account::resolve(&s, t).await,
        None => Ok(None),
    };
    let (user, mut denial) = match resolved {
        Ok(u) => (u, None),
        Err(e) => (None, Some(e)),
    };
    if denial.is_none() {
        if private && user.is_none() {
            if browser {
                let target = req
                    .uri()
                    .path_and_query()
                    .map_or(path.as_str(), |p| p.as_str());
                let location = format!(
                    "/login?from={}",
                    url::form_urlencoded::byte_serialize(target.as_bytes()).collect::<String>()
                );
                return Ok((
                    [(header::CACHE_CONTROL, "private, no-store")],
                    Redirect::to(&location),
                )
                    .into_response());
            }
            denial = Some(Error::new(StatusCode::UNAUTHORIZED, "未登录或会话已过期"));
        } else if admin && !user.as_ref().is_some_and(|u| u["role"] == "super_admin") {
            denial = Some(Error::new(StatusCode::FORBIDDEN, "需要超级管理员权限"));
        } else if write && !script {
            denial = validate_csrf(&mut req, &csrf).await.err();
        }
    }
    if !browser && let Some(error) = denial.take() {
        return Err(error);
    }
    let settings = if denial.as_ref().is_some_and(|e| e.status.is_server_error()) {
        Err(Error::internal())
    } else {
        s.config.get(&s).await
    };
    let failed = settings.is_err();
    let modules = s.extensions.modules;
    let (settings, theme, theme_pack) = match settings {
        Ok(config) => (config.values, config.theme, config.theme_pack),
        Err(_) => (
            content::defaults(modules).into(),
            crate::themes::default_theme(),
            None,
        ),
    };
    let base = settings["siteUrl"]
        .as_str()
        .filter(|v| !v.is_empty())
        .unwrap_or(&s.base)
        .trim_end_matches('/')
        .to_owned();
    let socials = if browser && !failed {
        content::socials(&s)
            .await
            .unwrap_or_else(|_| serde_json::json!([]).into())
    } else {
        serde_json::json!([]).into()
    };
    let ctx = Context::new(crate::state::RequestContext {
        options: s.options.clone(),
        theme,
        theme_pack,
        modules,
        navigation: s.navigation.clone(),
        user,
        token,
        csrf,
        nonce: hex::encode(rand::random::<[u8; 16]>()),
        settings,
        socials,
        base,
        ip,
    });
    req.extensions_mut().insert(ctx.clone());
    let mut res = if let Some(error) = denial {
        error.into_response()
    } else if failed && (browser || write || path == "/api/settings") {
        Error::internal().into_response()
    } else if let Some(module) = crate::plugins::business::encoded_owner(&path) {
        crate::plugins::business::forward(&s, module, req)
            .await
            .unwrap_or_else(IntoResponse::into_response)
    } else {
        req.extensions_mut().insert(s.clone());
        next.run(req).await
    };
    let status = res.status();
    if browser
        && (status.is_client_error() || status.is_server_error())
        && !get(res.headers(), "content-type").starts_with("text/html")
    {
        res = pages::error(&ctx, &path, status);
    }
    let headers = res.headers_mut();
    if browser || api {
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        if browser || path == "/api/auth/session" {
            headers.insert("x-csrf-token", ctx.csrf.parse().unwrap());
            if fresh {
                let flags = if s.production { "; Secure" } else { "" };
                headers.append(header::SET_COOKIE,format!("{cookie_name}={seed}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000{flags}").parse().unwrap());
            }
        }
    }
    headers.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        "referrer-policy",
        HeaderValue::from_static("strict-origin-when-cross-origin"),
    );
    headers.insert("x-frame-options", HeaderValue::from_static("SAMEORIGIN"));
    headers.insert(
        "permissions-policy",
        HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
    );
    if browser {
        let analytics = !admin
            && ctx.settings["analyticsScript"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty());
        let connect = if analytics { "'self' https:" } else { "'self'" };
        headers.insert("content-security-policy",format!("default-src 'self'; connect-src {connect}; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'nonce-{}'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: https:; media-src 'self' blob: https:; frame-src https:; worker-src 'self' blob:",ctx.nonce).parse().unwrap());
    }
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn multipart(filename: &str) -> Request {
        let body = format!(
            "--sample\r\nContent-Disposition: form-data; name=\"package\"{filename}\r\nContent-Type: application/zip\r\n\r\npayload\r\n--sample--\r\n"
        );
        Request::builder()
            .method("POST")
            .uri("/admin/plugins/packages/preview")
            .header(header::CONTENT_TYPE, "multipart/form-data; boundary=sample")
            .header("x-csrf-token", "token")
            .body(Body::from(body))
            .unwrap()
    }

    #[tokio::test]
    async fn header_csrf_does_not_skip_the_package_filename_check() {
        for filename in [
            "",
            r#"; filename="file.mjx.json""#,
            r#"; filename="bundle.zip.txt""#,
        ] {
            let error = validate_csrf(&mut multipart(filename), "token")
                .await
                .unwrap_err();
            assert_eq!(error.status, StatusCode::BAD_REQUEST);
        }
        let mut req = multipart(r#"; filename="bundle.ZiP""#);
        validate_csrf(&mut req, "token").await.unwrap();
        // Archive contents are checked in the package registry.
        assert_eq!(to_bytes(req.into_body(), 16).await.unwrap(), "payload");
    }
}
