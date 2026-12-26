//! The host owns the markup, CSS and public route allowlist for API v2.
//! The sandbox bounds each raw JSON response to 2 KiB before decoding.
use crate::{Error, Result, esc};
use serde::Deserialize;
use std::fmt::Write;

// An externally tagged enum requires exactly one key and rejects duplicate keys.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Output {
    Text(String),
    Components(Vec<Component>),
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
enum Component {
    Card { title: String, text: String },
    Metric { label: String, value: String },
    Notice { text: String, tone: String },
    Link { label: String, href: String },
}

fn decode(raw: &str) -> Result<Output> {
    serde_json::from_str(raw)
        .map_err(|_| Error::bad_request("插件输出应为只包含 text 或 components 的 JSON 对象"))
}

// Check decoded strings too, since JSON escape sequences bypass the wire check.
pub(super) fn check_text(text: &str, max_chars: usize) -> Result<()> {
    if text.trim().is_empty()
        || text.chars().count() > max_chars
        || text.chars().any(|c| {
            (c.is_control() && !matches!(c, '\n' | '\t'))
                || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
    {
        return Err(Error::bad_request(
            "插件文本为空、过长或包含不允许的控制字符",
        ));
    }
    Ok(())
}

// Match the public page routes in site::router and the canonical ASCII slugs
// from admin::validate::slugify. Never decode or normalize an arbitrary URL.
fn public_page(href: &str) -> bool {
    if matches!(
        href,
        "/" | "/posts" | "/about" | "/projects" | "/videos" | "/links" | "/gallery"
    ) {
        return true;
    }
    let Some((prefix, slug)) = href.rsplit_once('/') else {
        return false;
    };
    matches!(prefix, "/posts" | "/categories" | "/tags" | "/gallery")
        && (1..=191).contains(&slug.len())
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

pub(super) fn html(raw: &str, components_allowed: bool) -> Result<String> {
    if raw.is_empty() {
        return Ok(String::new());
    }
    let components = match decode(raw)? {
        Output::Text(text) => {
            check_text(&text, 2048)?;
            return Ok(esc(&text));
        }
        Output::Components(_) if !components_allowed => {
            return Err(Error::bad_request("插件未获 ui.components 授权"));
        }
        Output::Components(items) => items,
    };
    if !(1..=6).contains(&components.len()) {
        return Err(Error::bad_request("插件每次需输出 1 至 6 个组件"));
    }

    let mut out = String::with_capacity(raw.len() + components.len() * 224);
    for component in components {
        let rendered = match component {
            Component::Card { title, text } => {
                check_text(&title, 80)?;
                check_text(&text, 512)?;
                write!(
                    out,
                    r#"<div data-component="card" class="mt-3 first:mt-0 rounded-panel border border-hairline bg-card p-4 sm:p-5 [overflow-wrap:anywhere]"><strong class="block font-serif text-lg text-body">{}</strong><p class="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-muted">{}</p></div>"#,
                    esc(&title),
                    esc(&text)
                )
            }
            Component::Metric { label, value } => {
                check_text(&label, 48)?;
                check_text(&value, 48)?;
                write!(
                    out,
                    r#"<dl data-component="metric" class="mt-3 first:mt-0 rounded-panel bg-subtle p-4 sm:p-5 [overflow-wrap:anywhere]"><dt class="text-sm text-muted">{}</dt><dd class="mt-1 font-serif text-2xl tabular-nums text-body">{}</dd></dl>"#,
                    esc(&label),
                    esc(&value)
                )
            }
            Component::Notice { text, tone } => {
                check_text(&text, 512)?;
                let (border, label) = match tone.as_str() {
                    "info" => ("border-[var(--accent)]", "提示"),
                    "success" => ("border-[var(--ok)]", "成功"),
                    "warning" => ("border-[var(--warn)]", "注意"),
                    _ => return Err(Error::bad_request("插件提示类型无效")),
                };
                write!(
                    out,
                    r#"<p data-component="notice" class="mt-3 first:mt-0 border-l-2 {border} pl-4 whitespace-pre-wrap text-sm leading-relaxed text-body [overflow-wrap:anywhere]"><strong class="mr-2">{label}</strong>{}</p>"#,
                    esc(&text)
                )
            }
            Component::Link { label, href } => {
                check_text(&label, 48)?;
                if !public_page(&href) {
                    return Err(Error::bad_request("插件链接仅支持站内公开页面路径"));
                }
                write!(
                    out,
                    r#"<a data-component="link" class="mt-3 first:mt-0 block w-fit max-w-full text-accent underline underline-offset-4 [overflow-wrap:anywhere]" href="{}">{}</a>"#,
                    esc(&href),
                    esc(&label)
                )
            }
        };
        rendered.expect("writing to a String cannot fail");
    }
    Ok(out)
}

// Store plain text. The ledger escapes the note at the point of display.
pub(super) fn event_text(raw: &str) -> Result<String> {
    if raw.is_empty() {
        return Ok(String::new());
    }
    let Output::Text(text) = decode(raw)? else {
        return Err(Error::bad_request("插件事件仅支持 text 输出"));
    };
    if text.len() > 512 {
        return Err(Error::bad_request("插件事件文本超过 512 字节"));
    }
    check_text(&text, 512)?;
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn text_is_escaped_once_only_for_html() {
        let raw = r#"{"text":"<b> & \"'\n第二行"}"#;
        assert_eq!(
            html(raw, false).unwrap(),
            "&lt;b&gt; &amp; &quot;&#39;\n第二行"
        );
        assert_eq!(event_text(raw).unwrap(), "<b> & \"'\n第二行");
        assert_eq!(html("", true).unwrap(), "");
        assert_eq!(event_text("").unwrap(), "");
        for bad in [
            r#"{"text":""}"#,
            r#"{"text":" \t "}"#,
            r#"{"text":"hi\u0000"}"#,
            r#"{"text":"\u202ehi"}"#,
            r#"{"text":"x","text":"y"}"#,
            r#"{"text":"x","components":[]}"#,
            r#"{"text":"x","html":"y"}"#,
            r#"["x"]"#,
            "null",
        ] {
            assert!(html(bad, true).is_err(), "{bad}");
            assert!(event_text(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn components_need_permission_and_are_never_event_notes() {
        let raw = r#"{"components":[
            {"type":"card","title":"<title>","text":"<script>"},
            {"type":"metric","label":"<label>","value":"<value>"},
            {"type":"notice","text":"<notice>","tone":"warning"},
            {"type":"link","label":"<link>","href":"/posts/a-1"}
        ]}"#;
        assert!(html(raw, false).is_err());
        assert!(event_text(raw).is_err());
        let fragment = html(raw, true).unwrap();
        assert_eq!(fragment.matches("data-component=").count(), 4);
        for field in ["title", "script", "label", "value", "notice", "link"] {
            assert!(fragment.contains(&format!("&lt;{field}&gt;")));
        }
        assert!(fragment.contains(r#"href="/posts/a-1""#));
    }

    #[test]
    fn invalid_component_rejects_whole_fragment() {
        for item in [
            r#"{"type":"card","title":"t","text":"ok","style":"x"}"#,
            r#"{"type":"card","type":"card","title":"t","text":"ok"}"#,
            r#"{"type":"card","title":"t","text":"a","text":"b"}"#,
            r#"{"type":"metric","label":"n","value":123}"#,
            r#"{"type":"metric","label":"","value":"0"}"#,
            r#"{"type":"notice","tone":"other","text":"x"}"#,
            r#"{"type":"notice","tone":{"info":null},"text":"x"}"#,
            r#"{"type":"link","label":"x","href":"/admin"}"#,
            r#"{"type":"raw","html":"x"}"#,
        ] {
            let raw =
                format!(r#"{{"components":[{{"type":"link","label":"ok","href":"/"}},{item}]}}"#);
            assert!(html(&raw, true).is_err(), "{item}");
        }
    }

    #[test]
    fn enforce_item_character_and_event_byte_limits() {
        for count in [0, 1, 6, 7] {
            let item = json!({"type":"metric","label":"数量","value":"1"});
            let raw = json!({"components":vec![item; count]}).to_string();
            assert_eq!(html(&raw, true).is_ok(), (1..=6).contains(&count));
        }
        for n in [80, 81] {
            let raw = json!({"components":[{"type":"card","title":"字".repeat(n),"text":"x"}]})
                .to_string();
            assert_eq!(html(&raw, true).is_ok(), n == 80);
        }
        let text = "字".repeat(170) + "ab";
        assert_eq!(event_text(&json!({"text":text}).to_string()).unwrap(), text);
        assert!(event_text(&json!({"text":text+"c"}).to_string()).is_err());
    }

    #[test]
    fn links_are_limited_to_public_routes_and_single_slugs() {
        for good in [
            "/",
            "/posts",
            "/tags/rust",
            "/categories/web",
            "/gallery/a-1",
            "/links",
            "/about",
            "/videos",
            "/projects",
        ] {
            assert!(public_page(good), "{good}");
        }
        for bad in [
            "https://evil",
            "//evil",
            "/\\evil",
            "/%2fexample.org",
            "/admin",
            "/api/posts",
            "/posts/",
            "/posts/a?b",
            "/posts/a#b",
            "/posts/../admin",
            "/posts/%252f",
            "/posts/a\\b",
            "/posts/a@b",
            "/posts/\ta",
            "/posts/a\"",
        ] {
            assert!(!public_page(bad), "{bad}");
        }
    }
}
