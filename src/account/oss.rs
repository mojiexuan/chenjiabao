//! 兼容旧站的 OSS 自定义域名和 V4 授权。对象名只允许服务端生成的安全字符。
use super::crypto::{digest, hmac, random};
use crate::{Error, Result};
use axum::{body::Bytes, http::StatusCode};
use chrono::{Local, Utc};
use reqwest::{Client, Method, redirect::Policy};
use std::{env, sync::LazyLock, time::Duration};

const PREFIX: &str = "chenjiabao/blog/";
const UNSIGNED: &str = "UNSIGNED-PAYLOAD";

struct Storage {
    id: String,
    secret: String,
    region: String,
    bucket: String,
    endpoint: String,
}

fn setting(key: &str) -> Option<String> {
    env::var(format!("ALIBABA_CLOUD_OSS_{key}"))
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

fn configure() -> Option<Storage> {
    let region = setting("REGION")?;
    let endpoint = setting("ENDPOINT")?;
    let parsed = url::Url::parse(&endpoint).ok()?;
    if parsed.scheme() != "https"
        || !parsed.has_host()
        || parsed.path() != "/"
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return None;
    }
    Some(Storage {
        id: setting("ACCESS_KEY_ID")?,
        secret: setting("ACCESS_KEY_SECRET")?,
        region: region.strip_prefix("oss-").unwrap_or(&region).to_owned(),
        bucket: setting("BUCKET_NAME")?,
        endpoint: endpoint.trim_end_matches('/').to_owned(),
    })
}

static STORAGE: LazyLock<Option<Storage>> = LazyLock::new(configure);
static CLIENT: LazyLock<Client> = LazyLock::new(|| {
    Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(90))
        .build()
        .expect("HTTPS client")
});

fn storage() -> Result<&'static Storage> {
    STORAGE.as_ref().ok_or_else(|| {
        Error::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "OSS 未配置，请检查 ALIBABA_CLOUD_OSS_* 环境变量",
        )
    })
}

fn is_object(key: &str) -> bool {
    key.starts_with(PREFIX)
        && key.split('/').all(|s| !matches!(s, "" | "." | ".."))
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'_' | b'-' | b'.'))
}

impl Storage {
    fn signature(
        &self,
        method: &Method,
        key: &str,
        timestamp: &str,
        content_type: Option<&str>,
    ) -> String {
        let day = &timestamp[..8];
        let mut signed = String::new();
        if let Some(mime) = content_type {
            signed.push_str(&format!("content-type:{mime}\n"));
        }
        signed.push_str(&format!(
            "x-oss-content-sha256:{UNSIGNED}\nx-oss-date:{timestamp}\n"
        ));
        if content_type.is_some() {
            signed.push_str("x-oss-forbid-overwrite:true\nx-oss-storage-class:Standard\n");
        }
        let canonical = format!("{method}\n/{}/{key}\n\n{signed}\n\n{UNSIGNED}", self.bucket);
        let scope = format!("{day}/{}/oss/aliyun_v4_request", self.region);
        let to_sign = format!(
            "OSS4-HMAC-SHA256\n{timestamp}\n{scope}\n{}",
            digest(&canonical)
        );
        let day_key = hmac(format!("aliyun_v4{}", self.secret).as_bytes(), day);
        let region_key = hmac(&day_key, &self.region);
        let key = hmac(&hmac(&region_key, "oss"), "aliyun_v4_request");
        let signature = hex::encode(hmac(&key, &to_sign));
        format!(
            "OSS4-HMAC-SHA256 Credential={}/{scope},Signature={signature}",
            self.id
        )
    }

    async fn send(&self, key: &str, file: Option<(Bytes, &str)>) -> Result<String> {
        if !is_object(key) {
            return Err(Error::bad_request("无效的文件路径"));
        }
        let method = if file.is_some() {
            Method::PUT
        } else {
            Method::DELETE
        };
        let date = Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
        let auth = self.signature(&method, key, &date, file.as_ref().map(|(_, mime)| *mime));
        let url = format!("{}/{key}", self.endpoint);
        let mut request = CLIENT
            .request(method, &url)
            .header("authorization", auth)
            .header("x-oss-date", date)
            .header("x-oss-content-sha256", UNSIGNED);
        if let Some((bytes, mime)) = file {
            request = request
                .header("content-type", mime)
                .header("x-oss-forbid-overwrite", "true")
                .header("x-oss-storage-class", "Standard")
                .header("content-disposition", "inline")
                .header("cache-control", "public, max-age=31536000, immutable")
                .body(bytes);
        }
        let response = request.send().await;
        if !matches!(response, Ok(resp) if resp.status().is_success()) {
            return Err(Error::new(StatusCode::BAD_GATEWAY, "OSS 存储操作失败"));
        }
        Ok(url)
    }

    fn object_key<'a>(&self, input: &'a str) -> Option<&'a str> {
        let key = input
            .strip_prefix(&format!("{}/", self.endpoint))
            .unwrap_or(input)
            .trim_start_matches('/');
        is_object(key).then_some(key)
    }
}

pub(super) fn ready() -> Result<()> {
    storage().map(|_| ())
}

pub(super) async fn put(
    data: Bytes,
    mime: &str,
    extension: &str,
    avatar_owner: Option<i32>,
) -> Result<(String, String)> {
    let now = Local::now();
    let folder = avatar_owner
        .map(|id| format!("avatars/{id}/"))
        .unwrap_or_default();
    let key = format!(
        "{PREFIX}{}/{folder}{}_{}.{}",
        now.format("%Y%m%d"),
        now.format("%Y%m%d%H%M%S"),
        hex::encode_upper(random::<8>()),
        extension
    );
    let url = storage()?.send(&key, Some((data, mime))).await?;
    Ok((url, key))
}

pub async fn delete_object(url_or_key: &str) -> Result<()> {
    if let Some(client) = STORAGE.as_ref()
        && let Some(key) = client.object_key(url_or_key)
    {
        client.send(key, None).await?;
    }
    Ok(())
}

pub(super) async fn drop_old_avatar(id: i32, old: &str) {
    if let Some(client) = STORAGE.as_ref()
        && let Some(key) = client.object_key(old)
        && key.contains(&format!("/avatars/{id}/"))
    {
        let _ = client.send(key, None).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_ali_oss_v4_sdk_for_cname() {
        let storage = Storage {
            id: "example-id".to_owned(),
            secret: "test-secret".to_owned(),
            region: "cn-chengdu".to_owned(),
            bucket: "example-bucket".to_owned(),
            endpoint: "https://cdn.example.org".to_owned(),
        };
        let key = "chenjiabao/blog/20240515/image.png";
        let date = "20240515T124233Z";
        for (method, mime, expected) in [
            (
                Method::PUT,
                Some("image/png"),
                "1be154eb7ccbce32e341ca5a3d7f758070a0e7ec5b10d41c997b54cc9fe65594",
            ),
            (
                Method::DELETE,
                None,
                "7dcc26c5693a1eaf6836913ca1ccd74e12a8eaf82c896e0e50e3c4bc2695ba7c",
            ),
        ] {
            assert_eq!(
                storage.signature(&method, key, date, mime),
                format!(
                    "OSS4-HMAC-SHA256 Credential=example-id/20240515/cn-chengdu/oss/aliyun_v4_request,Signature={expected}"
                )
            );
        }
        assert_eq!(
            storage.object_key("https://cdn.example.org/chenjiabao/blog/20240515/image.png"),
            Some(key)
        );
        for path in [
            "https://elsewhere.test/chenjiabao/blog/file",
            "chenjiabao/blog/../private",
            "chenjiabao/blog/%2e%2e/private",
            "other/image.jpg",
        ] {
            assert_eq!(storage.object_key(path), None);
        }
    }
}
