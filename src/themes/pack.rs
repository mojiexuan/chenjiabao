//! An uploaded pack selects a compiled layout and six literal colours. Neither
//! uploaded bytes nor database records are ever treated as CSS or templates.
use super::{Error, Result, Theme, find};
use crate::{AppState, kernel::Event, plugins::packages::unpack_theme};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{Postgres, Transaction};
use std::sync::Arc;

const PREFIX: &str = "themePack.";
const LIMIT: i64 = 16;

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Manifest {
    pub id: String,
    pub version: String,
    pub name: String,
    pub description: String,
    pub base: String,
    light: Palette,
    dark: Palette,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Palette {
    background: String,
    foreground: String,
    accent: String,
}

fn luminance(value: &str) -> Result<f64> {
    let invalid = || Error::bad_request("请使用 # 加六位十六进制数字表示颜色");
    let hex = value.strip_prefix('#').ok_or_else(invalid)?;
    let mut channels = [0u8; 3];
    hex::decode_to_slice(hex, &mut channels).map_err(|_| invalid())?;
    let [r, g, b] = channels.map(|byte| {
        let c = f64::from(byte) / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    });
    Ok(0.2126 * r + 0.7152 * g + 0.0722 * b)
}

impl Palette {
    fn checked_css(&self, dark: bool) -> Result<String> {
        let bg = luminance(&self.background)?;
        let fg = luminance(&self.foreground)?;
        let accent = luminance(&self.accent)?;
        if (!dark && bg < 0.8) || (dark && bg > 0.035) {
            return Err(Error::bad_request(
                "请分别提供足够明亮的浅色背景和足够暗的深色背景",
            ));
        }
        for colour in [fg, accent] {
            if (colour.max(bg) + 0.05) / (colour.min(bg) + 0.05) < 4.5 {
                return Err(Error::bad_request(
                    "正文和强调色与背景的对比度均需达到 4.5:1",
                ));
            }
        }
        Ok(format!(
            ":root[data-theme-package]{mode}{{--bg:{background};--fg:{foreground};--accent:{accent};--accent-bright:{accent};--accent-hover:{accent};--on-accent:{background}}}",
            mode = if dark { ".dark" } else { "" },
            background = self.background,
            foreground = self.foreground,
            accent = self.accent
        ))
    }
}

fn valid_id(id: &str) -> bool {
    id.len() <= 40
        && id.strip_prefix("custom.").is_some_and(|name| {
            name.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
                && name
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        })
}

fn valid_text(value: &str, limit: usize) -> bool {
    !value.is_empty()
        && value.trim() == value
        && value.chars().count() <= limit
        && !value
            .chars()
            .any(|c| c.is_control() || matches!(c, '<' | '>'))
}

pub(crate) struct Pack {
    pub manifest: Manifest,
    pub shell: &'static Theme,
    pub digest: String,
    pub css: String,
}

impl Pack {
    pub(crate) fn checked(manifest: Manifest) -> Result<Self> {
        if !valid_id(&manifest.id) {
            return Err(Error::bad_request(
                "主题标识应以 custom. 开头，后接小写字母开头的英文、数字或短横线，最长 40 位",
            ));
        }
        if !valid_text(&manifest.name, 32)
            || !valid_text(&manifest.description, 120)
            || manifest.version.len() > 32
            || semver::Version::parse(&manifest.version).is_err()
        {
            return Err(Error::bad_request("请检查主题名称、简介和版本号"));
        }
        let shell = find(&manifest.base)
            .filter(|t| matches!(t.id, "paper" | "jade"))
            .ok_or_else(|| Error::bad_request("基础布局仅支持 paper 或 jade"))?;
        let css = manifest.light.checked_css(false)? + &manifest.dark.checked_css(true)?;
        let normalized = serde_json::to_vec(&manifest).map_err(|_| Error::internal())?;
        let digest = hex::encode(Sha256::digest(normalized));
        Ok(Self {
            manifest,
            shell,
            digest,
            css,
        })
    }

    pub fn preview(&self) -> [&str; 3] {
        let colours = &self.manifest.light;
        [&colours.background, &colours.foreground, &colours.accent]
    }
}

fn restore(id: &str, value: &str) -> Option<Pack> {
    if value.len() > 8192 {
        return None;
    }
    let pack = Pack::checked(serde_json::from_str(value).ok()?).ok()?;
    (pack.manifest.id == id).then_some(pack)
}

pub(crate) fn selected(
    raw: &serde_json::Value,
    fallback: &'static Theme,
) -> (&'static Theme, Option<Arc<Pack>>) {
    let id = raw["siteTheme"].as_str().unwrap_or_default();
    if valid_id(id) {
        if let Some(pack) = raw[format!("{PREFIX}{id}")]
            .as_str()
            .and_then(|v| restore(id, v))
        {
            return (pack.shell, Some(Arc::new(pack)));
        }
        tracing::warn!(theme = id, "主题包不存在或校验失败，已回退到内置主题");
    }
    (find(id).unwrap_or(fallback), None)
}

pub(crate) struct Stored {
    pub id: String,
    pub digest: String,
    pub pack: Option<Pack>,
}

pub(crate) async fn list(s: &AppState) -> Result<Vec<Stored>> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT key, coalesce(value,'') FROM site_settings WHERE key LIKE 'themePack.%' ORDER BY key",
    ).fetch_all(&s.db).await?;
    Ok(rows
        .into_iter()
        .filter_map(|(key, value)| {
            let id = key.strip_prefix(PREFIX).filter(|id| valid_id(id))?;
            let pack = restore(id, &value);
            Some(Stored {
                id: id.to_owned(),
                digest: hex::encode(Sha256::digest(value)),
                pack,
            })
        })
        .collect())
}

// A transaction lock also serializes the empty registry and the first ever
// selection. A concurrent removal must never strand the active theme.
async fn lock(s: &AppState) -> Result<Transaction<'_, Postgres>> {
    let mut tx = s.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(682146716)")
        .execute(&mut *tx)
        .await?;
    Ok(tx)
}

async fn ensure_inactive(tx: &mut Transaction<'_, Postgres>, id: &str) -> Result<()> {
    if sqlx::query("SELECT 1 FROM site_settings WHERE key='siteTheme' AND value=$1")
        .bind(id)
        .fetch_optional(&mut **tx)
        .await?
        .is_some()
    {
        return Err(Error::new(StatusCode::CONFLICT, "请先启用其他主题"));
    }
    Ok(())
}

fn stale() -> Error {
    Error::new(StatusCode::CONFLICT, "主题包已变更，请刷新页面")
}

pub(crate) async fn install(s: &AppState, archive: &[u8]) -> Result<()> {
    let bytes = unpack_theme(archive)
        .map_err(|_| Error::bad_request("ZIP 根目录只能包含一个不超过 8 KiB 的 theme.json 文件"))?;
    let pack = Pack::checked(
        serde_json::from_slice(&bytes)
            .map_err(|_| Error::bad_request("theme.json 格式或字段不正确"))?,
    )?;
    let value = serde_json::to_string(&pack.manifest).map_err(|_| Error::internal())?;
    let mut tx = lock(s).await?;
    let count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM site_settings WHERE key LIKE 'themePack.%'")
            .fetch_one(&mut *tx)
            .await?;
    if count >= LIMIT {
        return Err(Error::bad_request("最多安装 16 个主题包"));
    }
    let id = pack.manifest.id;
    ensure_inactive(&mut tx, &id).await?;
    if sqlx::query("INSERT INTO site_settings(key,value) VALUES ($1,$2) ON CONFLICT DO NOTHING")
        .bind(format!("{PREFIX}{id}"))
        .bind(value)
        .execute(&mut *tx)
        .await?
        .rows_affected()
        != 1
    {
        return Err(Error::new(
            StatusCode::CONFLICT,
            "已安装同名主题包，请先卸载旧版",
        ));
    }
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn uninstall(s: &AppState, id: &str, digest: &str) -> Result<()> {
    if !valid_id(id) {
        return Err(Error::bad_request("请选择已安装的主题包"));
    }
    let mut tx = lock(s).await?;
    ensure_inactive(&mut tx, id).await?;
    let key = format!("{PREFIX}{id}");
    let stored: String =
        sqlx::query_scalar("SELECT coalesce(value,'') FROM site_settings WHERE key=$1 FOR UPDATE")
            .bind(&key)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(stale)?;
    if hex::encode(Sha256::digest(stored)) != digest {
        return Err(stale());
    }
    sqlx::query("DELETE FROM site_settings WHERE key=$1")
        .bind(key)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn activate(s: &AppState, id: &str, digest: Option<&str>) -> Result<()> {
    let mut tx = lock(s).await?;
    if valid_id(id) {
        let value: Option<String> =
            sqlx::query_scalar("SELECT coalesce(value,'') FROM site_settings WHERE key=$1")
                .bind(format!("{PREFIX}{id}"))
                .fetch_optional(&mut *tx)
                .await?;
        let pack = value.and_then(|v| restore(id, &v)).ok_or_else(stale)?;
        if Some(pack.digest.as_str()) != digest {
            return Err(stale());
        }
    } else if find(id).is_none() {
        return Err(Error::bad_request("主题不存在"));
    }
    sqlx::query(
        "INSERT INTO site_settings(key,value) VALUES ('siteTheme',$1)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    s.emit(Event::AdminChanged {
        resource: "themes",
        id: None,
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXAMPLE: &str = include_str!("../../examples/themes/theme.json");

    #[test]
    fn only_checked_colours_enter_the_stylesheet() {
        for bad in [
            "red",
            "#123",
            "#12345678",
            "#12345;",
            "#123456;url(x)",
            "</style>",
            "#色值",
        ] {
            assert!(luminance(bad).is_err());
        }
        let mut manifest: Manifest = serde_json::from_str(EXAMPLE).unwrap();
        manifest.name = "var(--private)".into();
        let original = Pack::checked(manifest.clone()).unwrap();
        assert!(!original.css.contains("private"));
        assert!(original.css.contains(":root[data-theme-package].dark"));
        manifest.light.accent = "#222244".into();
        let next = Pack::checked(manifest.clone()).unwrap();
        assert_ne!(original.digest, next.digest);
        manifest.dark.accent = manifest.dark.background.clone();
        assert!(Pack::checked(manifest).is_err());
    }

    #[test]
    fn a_mismatched_or_invalid_record_never_replaces_the_fallback() {
        let fallback = find("jade").unwrap();
        let mut settings =
            serde_json::json!({"siteTheme":"custom.indigo", "themePack.custom.indigo":EXAMPLE});
        assert_eq!(selected(&settings, fallback).0.id, "paper");
        for broken in [
            "{}".to_owned(),
            EXAMPLE.replace("custom.indigo", "custom.other"),
            EXAMPLE.replace("#384288", "url(x)"),
        ] {
            settings["themePack.custom.indigo"] = broken.into();
            let (shell, pack) = selected(&settings, fallback);
            assert_eq!(shell.id, "jade");
            assert!(pack.is_none());
        }
    }
}
