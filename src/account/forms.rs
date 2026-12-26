use crate::{Error, Result};
use axum::{
    Json,
    body::Bytes,
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Redirect, Response},
};
use serde_json::Value;

pub fn form(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|h| h.to_str().ok())
        .is_some_and(|t| {
            t.split(';')
                .next()
                .unwrap_or_default()
                .trim()
                .eq_ignore_ascii_case("application/x-www-form-urlencoded")
        })
}

pub fn parse(headers: &HeaderMap, body: &Bytes) -> Result<Value> {
    let raw: Value = if form(headers) {
        serde_urlencoded::from_bytes(body).map_err(|_| Error::bad_request("表单格式错误"))?
    } else {
        let json = headers
            .get(header::CONTENT_TYPE)
            .and_then(|x| x.to_str().ok())
            .is_some_and(|t| {
                t.split(';')
                    .next()
                    .unwrap_or_default()
                    .trim()
                    .eq_ignore_ascii_case("application/json")
            });
        if !json {
            return Err(Error::new(
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "需要 JSON 或表单",
            ));
        }
        serde_json::from_slice(body).map_err(|_| Error::bad_request("请求内容格式错误"))?
    };
    if !raw.is_object() {
        return Err(Error::bad_request("请检查提交的信息"));
    }
    Ok(raw)
}

pub fn respond(headers: &HeaderMap, body: Value, location: &str) -> Response {
    if form(headers) {
        Redirect::to(location).into_response()
    } else {
        Json(body).into_response()
    }
}

pub fn from_path(raw: &str) -> &str {
    if raw.starts_with('/')
        && !raw.starts_with("//")
        && !raw.contains('\\')
        && raw.is_ascii()
        && raw.bytes().all(|ch| ch.is_ascii_graphic())
        && raw.len() <= 4096
    {
        raw
    } else {
        "/"
    }
}

pub fn agent(headers: &HeaderMap) -> Option<String> {
    headers
        .get(header::USER_AGENT)
        .and_then(|x| x.to_str().ok())
        .map(|x| x.chars().take(300).collect())
}

pub fn string<'a>(v: &'a Value, key: &str, min: usize, max: usize, msg: &str) -> Result<&'a str> {
    let val = match &v[key] {
        Value::Null if min == 0 => "",
        Value::String(s) => s.trim(),
        _ => return Err(Error::bad_request(msg)),
    };
    if !(min..=max).contains(&val.chars().count()) || val.contains('\0') {
        return Err(Error::bad_request(msg));
    }
    Ok(val)
}

pub fn email(v: &Value, key: &str) -> Result<String> {
    let invalid = "邮箱格式不对";
    let addr = string(v, key, 3, 191, invalid)?.to_lowercase();
    let valid = addr.split_once('@').is_some_and(|(name, domain)| {
        name.len() <= 64
            && domain.contains('.')
            && !domain.starts_with('.')
            && !domain.ends_with('.')
    });
    if !valid || addr.parse::<lettre::Address>().is_err() || addr.contains(['\r', '\n']) {
        return Err(Error::bad_request(invalid));
    }
    Ok(addr)
}

pub fn link<'a>(v: &'a Value, key: &str, max: usize, required: bool) -> Result<Option<&'a str>> {
    let msg = "链接需要以 http:// 或 https:// 开头";
    let raw = string(v, key, usize::from(required), max, msg)?;
    if raw.is_empty() {
        return Ok(None);
    }
    let parsed = url::Url::parse(raw).map_err(|_| Error::bad_request(msg))?;
    if !matches!(parsed.scheme(), "http" | "https")
        || !raw
            .split_once("://")
            .is_some_and(|(prefix, _)| prefix.eq_ignore_ascii_case(parsed.scheme()))
        || raw.contains('\\')
        || !parsed.has_host()
        || raw.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err(Error::bad_request(msg));
    }
    Ok(Some(raw))
}

pub fn id(v: &Value) -> Result<i32> {
    let number = match v {
        Value::String(x) => x.parse().ok(),
        _ => v.as_i64().and_then(|x| i32::try_from(x).ok()),
    };
    number
        .filter(|x| *x > 0)
        .ok_or_else(|| Error::bad_request("ID 不合法"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn native_forms_preserve_codes_and_query_strings() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::CONTENT_TYPE,
            "application/x-www-form-urlencoded; charset=UTF-8"
                .parse()
                .unwrap(),
        );
        let body = Bytes::from_static(b"code=001234&from=%2Fadmin%3Fx%3D1&_csrf=123");
        let data = parse(&headers, &body).unwrap();
        assert_eq!(data["code"], "001234");
        assert_eq!(data["from"], "/admin?x=1");
    }

    #[test]
    fn redirects_stay_internal() {
        assert_eq!(from_path("/admin/posts?x=1"), "/admin/posts?x=1");
        for from in [
            "//other",
            "/\\example.org",
            "http://other",
            "/\nheader",
            "/\t/host",
        ] {
            assert_eq!(from_path(from), "/");
        }
    }

    #[test]
    fn validates_identity_and_contact_fields() {
        assert!(email(&json!({"mail":"invalid"}), "mail").is_err());
        assert!(
            link(
                &json!({"website":"https:example.com"}),
                "website",
                300,
                true
            )
            .is_err()
        );
        assert!(
            link(
                &json!({"website":"javascript:alert(1)"}),
                "website",
                300,
                false
            )
            .is_err()
        );
        assert!(id(&json!(1.2)).is_err());
        assert!(id(&json!("0")).is_err());
        assert!(id(&json!(2147483648_i64)).is_err());
        assert_eq!(id(&json!("12")).ok(), Some(12));
        assert_eq!(
            email(&json!({"mail":" Foo@Example.com "}), "mail")
                .ok()
                .as_deref(),
            Some("foo@example.com")
        );
    }
}
