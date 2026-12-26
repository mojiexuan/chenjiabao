use super::{crypto::ip_hash, limited, oss, user, user_id};
use crate::{AppState, Context, Error, Result, kernel::Event};
use axum::{
    Extension, Json,
    body::Bytes,
    extract::{Multipart, State},
    http::StatusCode,
};
use serde_json::{Value, json};

fn detect(b: &[u8]) -> Option<(&'static str, &'static str)> {
    if b.len() < 12 {
        return None;
    }
    if b.starts_with(&[255, 216, 255]) {
        return Some(("image/jpeg", "jpg"));
    }
    if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some(("image/png", "png"));
    }
    if b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a") {
        return Some(("image/gif", "gif"));
    }
    if b.starts_with(b"RIFF") && &b[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    if b.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
        return Some(("video/webm", "webm"));
    }
    if &b[4..8] == b"ftyp" {
        return match &b[8..12] {
            b"avif" | b"avis" => Some(("image/avif", "avif")),
            b"isom" | b"iso2" | b"mp41" | b"mp42" | b"avc1" | b"M4V " | b"dash" | b"mmp4" => {
                Some(("video/mp4", "mp4"))
            }
            _ => None,
        };
    }
    None
}

#[derive(Default)]
struct Upload {
    filename: String,
    mime: String,
    data: Bytes,
    width: Option<i32>,
    height: Option<i32>,
}

fn dimension(raw: &str) -> Result<Option<i32>> {
    if raw.trim().is_empty() {
        return Ok(None);
    }
    raw.trim()
        .parse::<i32>()
        .ok()
        .filter(|n| (1..=20_000).contains(n))
        .map(Some)
        .ok_or_else(|| Error::bad_request("图片尺寸不合法"))
}

fn malformed(error: axum::extract::multipart::MultipartError) -> Error {
    Error::new(error.status(), "上传内容格式错误或文件过大")
}

async fn parse(mut body: Multipart, avatar: bool) -> Result<Upload> {
    let mut upload = Upload::default();
    while let Some(field) = body.next_field().await.map_err(malformed)? {
        match field.name() {
            Some("file") if upload.filename.is_empty() => {
                upload.filename = field.file_name().unwrap_or("").chars().take(255).collect();
                upload.mime = field.content_type().unwrap_or_default().to_string();
                upload.data = field.bytes().await.map_err(malformed)?;
                if upload.filename.is_empty() || upload.data.is_empty() {
                    return Err(Error::bad_request("没有收到文件"));
                }
                if upload.data.len() > if avatar { 2 << 20 } else { 50 << 20 } {
                    return Err(Error::new(
                        StatusCode::PAYLOAD_TOO_LARGE,
                        if avatar {
                            "头像不能超过 2MB"
                        } else {
                            "文件超过 50MB 上限"
                        },
                    ));
                }
            }
            Some("width") => upload.width = dimension(&field.text().await.map_err(malformed)?)?,
            Some("height") => upload.height = dimension(&field.text().await.map_err(malformed)?)?,
            _ => return Err(Error::bad_request("上传字段无效")),
        }
    }
    if upload.data.is_empty() {
        return Err(Error::bad_request("没有收到文件"));
    }
    Ok(upload)
}

async fn upload(s: &AppState, ctx: &Context, body: Multipart, avatar: bool) -> Result<Json<Value>> {
    let id = user_id(ctx)?;
    if !avatar && user(ctx)?["role"] != "super_admin" {
        return Err(Error::new(StatusCode::FORBIDDEN, "需要超级管理员权限"));
    }
    oss::ready()?;
    let (key, max) = if avatar {
        ("avatar", 5)
    } else {
        ("upload", 30)
    };
    if !s
        .allow(
            &format!("{key}:{id}:{}", ip_hash(&ctx.ip, &s.secret)),
            max,
            600,
        )
        .await
    {
        return Err(limited("上传太频繁了，稍后再试"));
    }
    let Upload {
        filename,
        mime,
        data,
        width,
        height,
    } = parse(body, avatar).await?;
    let Some((detected, extension)) = detect(&data) else {
        return Err(Error::new(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "不支持的文件格式",
        ));
    };
    if detected != mime || avatar && !matches!(extension, "jpg" | "png" | "webp" | "avif") {
        return Err(Error::new(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "文件内容与声明的类型不符或格式不受支持",
        ));
    }
    let size = data.len() as i32;
    let (url, key) = oss::put(data, &mime, extension, avatar.then_some(id)).await?;
    if avatar {
        return Ok(Json(json!({"ok":true,"url":url})));
    }
    let result = sqlx::query_scalar(
        "INSERT INTO media(url,key,filename,mime_type,size,width,height)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
    )
    .bind(&url)
    .bind(&key)
    .bind(filename)
    .bind(mime)
    .bind(size)
    .bind(width)
    .bind(height)
    .fetch_one(&s.db)
    .await;
    let media_id: i32 = match result {
        Ok(id) => id,
        Err(err) => {
            let _ = oss::delete_object(&key).await;
            return Err(err.into());
        }
    };
    s.emit(Event::AdminChanged {
        resource: "media",
        id: Some(media_id),
    });
    Ok(Json(
        json!({"ok": true, "url":url, "key":key, "width":width, "height":height}),
    ))
}

pub async fn avatar(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    body: Multipart,
) -> Result<Json<Value>> {
    upload(&s, &ctx, body, true).await
}

pub async fn media(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    body: Multipart,
) -> Result<Json<Value>> {
    upload(&s, &ctx, body, false).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn media_types_and_limits() {
        assert_eq!(detect(b"RIFF1234WEBP"), Some(("image/webp", "webp")));
        assert_eq!(detect(b"1234ftypavif"), Some(("image/avif", "avif")));
        assert_eq!(detect(b"1234ftypiso2"), Some(("video/mp4", "mp4")));
        assert_eq!(detect(b"1234ftypbad "), None);
        assert_eq!(detect(b"<svg>"), None);
        assert!(dimension("20000").is_ok());
        assert!(dimension("0").is_err());
        assert!(dimension("20001").is_err());
    }
}
