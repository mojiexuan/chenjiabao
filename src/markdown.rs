use crate::{AppState, Error, Result, esc};
use pulldown_cmark::{CodeBlockKind, Event, Options, Parser, Tag, TagEnd, html};
use serde_json::{Value, json};
use std::{collections::HashMap, fmt::Write, sync::LazyLock};
use syntect::{
    easy::HighlightLines,
    highlighting::{Color, ThemeSet},
    parsing::SyntaxSet,
    util::LinesWithEndings,
};

pub struct Rendered {
    pub html: String,
    pub toc: Vec<Value>,
}

pub async fn run(s: &AppState, markdown: String) -> Result<Rendered> {
    let permit = s
        .cpu
        .clone()
        .acquire_owned()
        .await
        .map_err(|_| Error::internal())?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        render(&markdown)
    })
    .await
    .map_err(|_| Error::internal())
}

fn unique_id(text: &str, used: &mut HashMap<String, usize>) -> String {
    let base = text
        .trim()
        .to_lowercase()
        .chars()
        .filter_map(|c| {
            if c.is_alphanumeric() || c == '_' || c == '-' {
                Some(c)
            } else if c.is_whitespace() {
                Some('-')
            } else {
                None
            }
        })
        .collect::<String>();
    let base = if base.is_empty() {
        "section".to_string()
    } else {
        base
    };
    let mut id = base.clone();
    while used.contains_key(&id) {
        let n = used.entry(base.clone()).or_default();
        *n += 1;
        id = format!("{base}-{n}");
    }
    used.insert(id.clone(), 0);
    id
}

fn safe_event(mut event: Event<'_>) -> Option<Event<'_>> {
    match &mut event {
        Event::Html(_) | Event::InlineHtml(_) => return None,
        Event::Start(Tag::Link { dest_url, .. } | Tag::Image { dest_url, .. }) => {
            let href = dest_url.trim();
            let allowed = href
                .split(['/', '?', '#'])
                .next()
                .is_none_or(|s| !s.contains(':'))
                || ["https://", "http://", "mailto:"]
                    .iter()
                    .any(|prefix| href.to_ascii_lowercase().starts_with(prefix));
            if !allowed || href.contains(char::is_control) || href.contains('\\') {
                *dest_url = "#".into();
            }
        }
        _ => {}
    }
    Some(event)
}
fn render(text: &str) -> Rendered {
    let mut parser = Parser::new_ext(
        text,
        Options::ENABLE_TABLES
            | Options::ENABLE_STRIKETHROUGH
            | Options::ENABLE_TASKLISTS
            | Options::ENABLE_FOOTNOTES
            | Options::ENABLE_GFM,
    )
    .filter_map(safe_event);
    let mut toc = Vec::new();
    let mut used = HashMap::new();
    let mut events = Vec::new();
    while let Some(event) = parser.next() {
        match event {
            Event::Start(Tag::Heading { level, .. }) => {
                let children: Vec<_> = parser
                    .by_ref()
                    .take_while(|e| !matches!(e, Event::End(TagEnd::Heading(_))))
                    .collect();
                let raw = children
                    .iter()
                    .filter_map(|e| match e {
                        Event::Text(s) | Event::Code(s) => Some(s.as_ref()),
                        _ => None,
                    })
                    .collect::<String>();
                let title = raw.trim();
                let id = unique_id(title, &mut used);
                let n = level as u8;
                if (2..=3).contains(&n) && !title.is_empty() {
                    toc.push(json!({"level":n,"text":title,"id":id}));
                }
                let mut heading =
                    format!(r##"<h{n} id="{id}"><a class="heading-anchor" href="#{id}">"##);
                html::push_html(
                    &mut heading,
                    children.into_iter().filter(|e| {
                        !matches!(e, Event::Start(Tag::Link { .. }) | Event::End(TagEnd::Link))
                    }),
                );
                let _ = writeln!(heading, "</a></h{n}>");
                events.push(Event::Html(heading.into()));
            }
            Event::Start(Tag::CodeBlock(kind)) => {
                let lang = match &kind {
                    CodeBlockKind::Fenced(s) => s.split_whitespace().next().unwrap_or(""),
                    _ => "",
                };
                let code = parser
                    .by_ref()
                    .take_while(|e| !matches!(e, Event::End(TagEnd::CodeBlock)))
                    .filter_map(|e| {
                        if let Event::Text(t) = e {
                            Some(t.into_string())
                        } else {
                            None
                        }
                    })
                    .collect::<String>();
                events.push(Event::Html(highlight(lang, &code).into()));
            }
            _ => events.push(event),
        }
    }
    let mut html = String::with_capacity(text.len() * 2);
    html::push_html(&mut html, events.into_iter());
    Rendered { html, toc }
}

static SYNTAX: LazyLock<SyntaxSet> = LazyLock::new(SyntaxSet::load_defaults_newlines);
static THEMES: LazyLock<ThemeSet> = LazyLock::new(ThemeSet::load_defaults);
fn color(c: Color) -> String {
    format!("#{:02x}{:02x}{:02x}", c.r, c.g, c.b)
}

fn highlight(lang: &str, source: &str) -> String {
    let mut out = String::from(
        r#"<pre class="shiki" style="--shiki-light-bg:#f6f8fa;--shiki-dark-bg:#22272e"><code>"#,
    );
    let lang = match lang {
        "ts" | "typescript" | "jsx" | "tsx" => "js",
        "sh" => "bash",
        "rs" => "rust",
        _ => lang,
    };
    let syntax = if lang.is_empty() || source.len() > 100_000 {
        None
    } else {
        SYNTAX.find_syntax_by_token(lang)
    };
    if let Some(syntax) = syntax {
        let mut light = HighlightLines::new(syntax, &THEMES.themes["InspiredGitHub"]);
        let mut dark = HighlightLines::new(syntax, &THEMES.themes["base16-ocean.dark"]);
        for line in LinesWithEndings::from(source) {
            if line.len() > 4096 {
                out.push_str(&esc(line));
                continue;
            }
            if let (Ok(a), Ok(b)) = (
                light.highlight_line(line, &SYNTAX),
                dark.highlight_line(line, &SYNTAX),
            ) {
                for ((style, word), shadow) in a.into_iter().zip(
                    b.iter()
                        .map(|v| v.0.foreground)
                        .chain(std::iter::repeat(Color::WHITE)),
                ) {
                    let _ = write!(
                        out,
                        r#"<span style="--shiki-light:{};--shiki-dark:{}">{}</span>"#,
                        color(style.foreground),
                        color(shadow),
                        esc(word)
                    );
                }
            } else {
                out.push_str(&esc(line))
            }
        }
    } else {
        out.push_str(&esc(source))
    }
    out.push_str("</code></pre>\n");
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn same_ids() {
        let r = render(
            "# 安装\n\n## 安装\n\n~~~\n## 跳过\n~~~\n\n### **安装**\n\n## `foo_bar`\n\n## foo_bar-1\n\n## foo_bar",
        );
        assert_eq!(
            r.toc
                .iter()
                .map(|v| v["id"].as_str().unwrap())
                .collect::<Vec<_>>(),
            ["安装-1", "安装-2", "foo_bar", "foo_bar-1", "foo_bar-2"]
        );
        for t in r.toc {
            assert!(r.html.contains(&format!("id={}", t["id"])))
        }
    }
    #[test]
    fn safe_links_and_raw_html() {
        let r = render(
            "<script>bad()</script>\n\n[坏链接](javascript:bad)\n\n~~~rust\nfn main() {}\n~~~",
        );
        assert!(!r.html.contains("<script"));
        assert!(!r.html.contains("javascript:"));
        assert!(r.html.contains("--shiki-light:"));
    }
}
