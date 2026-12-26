use super::*;
use chrono::{DateTime, Utc};
use pinyin::ToPinyin;

pub fn string<'a>(body: &'a Value, key: &str, max: usize, required: bool) -> Result<&'a str> {
    let value = match body.get(key) {
        Some(Value::String(s)) => s.trim(),
        None if !required => "",
        _ => return Err(bad(&format!("{key} 应为文本"))),
    };
    if (required && value.is_empty()) || value.chars().count() > max || value.contains('\0') {
        return Err(bad(&format!("请检查 {key}，最多 {max} 个字")));
    }
    Ok(value)
}

pub fn optional(v: &str) -> Option<&str> {
    (!v.is_empty()).then_some(v)
}

pub fn url<'a>(body: &'a Value, key: &str, required: bool) -> Result<Option<&'a str>> {
    checked_url(body, key, required, false)
}

pub fn checked_url<'a>(
    body: &'a Value,
    key: &str,
    required: bool,
    allow_mail: bool,
) -> Result<Option<&'a str>> {
    let val = string(body, key, 500, required)?;
    if val.is_empty() {
        return Ok(None);
    }
    let parsed = url::Url::parse(val).map_err(|_| bad("请输入有效链接"))?;
    if !(matches!(parsed.scheme(), "http" | "https")
        && parsed.has_host()
        && val
            .split_once("://")
            .is_some_and(|(prefix, _)| prefix.eq_ignore_ascii_case(parsed.scheme()))
        || allow_mail && parsed.scheme() == "mailto" && !parsed.path().is_empty())
        || val.chars().any(char::is_whitespace)
    {
        return Err(bad("请检查链接协议或格式"));
    }
    Ok(Some(val))
}

pub fn video_url(body: &Value, provider: &str) -> Result<String> {
    let raw = string(body, "videoUrl", 500, true)?;
    match provider {
        "bilibili"
            if raw.starts_with("BV")
                && raw.len() == 12
                && raw.bytes().all(|c| c.is_ascii_alphanumeric()) =>
        {
            Ok(format!("https://www.bilibili.com/video/{raw}/"))
        }
        "youtube"
            if raw.len() == 11
                && raw
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-') =>
        {
            Ok(format!("https://youtu.be/{raw}"))
        }
        _ => url(body, "videoUrl", true).map(|v| v.unwrap_or_default().to_owned()),
    }
}

pub fn flag(body: &Value, key: &str, d: bool) -> Result<bool> {
    match body.get(key) {
        Some(v) => v.as_bool().ok_or_else(|| bad("开关参数格式错误")),
        None => Ok(d),
    }
}

pub fn int(v: &Value, min: i32, max: i32) -> Result<i32> {
    v.as_i64()
        .and_then(|n| i32::try_from(n).ok())
        .or_else(|| v.as_str()?.parse().ok())
        .filter(|n| (min..=max).contains(n))
        .ok_or_else(|| bad("数值超出范围或不是整数"))
}

pub fn id(v: &Value) -> Result<i32> {
    int(v, 1, i32::MAX)
}
pub fn nullable(v: &Value, min: i32, max: i32) -> Result<Option<i32>> {
    if v.is_null() || v == "" {
        Ok(None)
    } else {
        int(v, min, max).map(Some)
    }
}
pub fn instant(v: &Value) -> Result<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(v.as_str().unwrap_or(""))
        .map(|t| t.with_timezone(&Utc))
        .map_err(|_| bad("时间格式不合法"))
}

pub fn slugify(name: &str) -> String {
    let mut result = String::new();
    let mut dash = false;
    for c in name.trim().chars() {
        if c.is_ascii_alphanumeric() {
            if dash && !result.is_empty() {
                result.push('-')
            }
            result.push(c.to_ascii_lowercase());
            dash = false;
        } else if let Some(py) = c.to_pinyin() {
            if !result.is_empty() {
                result.push('-')
            }
            result.push_str(py.plain());
            dash = true;
        } else if c.is_whitespace() || c == '_' || c == '-' {
            dash = true;
        }
    }
    if result.is_empty() {
        return "untitled".to_owned();
    }
    result.truncate(100);
    result.trim_end_matches('-').to_string()
}

pub fn slug(body: &Value, fallback: &str) -> Result<String> {
    let input = string(body, "slug", 191, false)?;
    if !input.chars().all(|c| {
        c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c.to_pinyin().is_some()
    }) {
        return Err(bad("slug 只能包含小写字母、数字、连字符或中文"));
    }
    Ok(slugify(optional(input).unwrap_or(fallback)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn chinese_titles_and_paths() {
        assert_eq!(slugify("我的第一篇文章"), "wo-de-di-yi-pian-wen-zhang");
        assert_eq!(slugify("Rust 和 SQLx"), "rust-he-sqlx");
        assert_eq!(slugify("A_b  c"), "a-b-c");
        assert!(slug(&json!({"slug":"../x"}), "").is_err());
    }
    #[test]
    fn invalid_input_rejected() {
        assert!(url(&json!({"url":"javascript:alert()"}), "url", true).is_err());
        assert!(url(&json!({"url":"http:example.org"}), "url", true).is_err());
        assert_eq!(
            video_url(&json!({"videoUrl":"BV1xx411c7mD"}), "bilibili").unwrap(),
            "https://www.bilibili.com/video/BV1xx411c7mD/"
        );
        assert!(video_url(&json!({"videoUrl":"BV1xx411c7mD"}), "self").is_err());
        assert!(id(&json!(0)).is_err());
        assert!(flag(&json!({"visible":"no"}), "visible", true).is_err());
    }
}
