//! Validate settings when assembling a candidate and prepare immutable values
//! for the renderers. No lookup by plugin ID is needed on the request path.
use crate::{Error, Result, esc};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug)]
pub struct Field {
    pub label: &'static str,
    pub default: &'static str,
    pub max: usize,
    pub numeric: bool,
}

impl Field {
    const fn text(label: &'static str, default: &'static str, max: usize) -> Self {
        Self {
            label,
            default,
            max,
            numeric: false,
        }
    }
}

const COMMENTS: Field = Field::text("评论区标题", "评论", 24);
const GALLERY: Field = Field::text(
    "影像页简介",
    "一些光影，一些日常。点开看大图，方向键可以翻页。",
    160,
);
const LINKS: Field = Field::text(
    "友链页简介",
    "互联网上还有很多认真写东西的人，这些是我常逛的。",
    160,
);
const TOOLBOX: Field = Field::text("工具箱标题", "在用的工具", 40);
pub(crate) const COPY: Field = Field::text("复制按钮提示语", "复制代码", 32);
const RELATED: Field = Field {
    label: "推荐文章数量",
    default: "3",
    max: 3,
    numeric: true,
};

pub fn field(id: &str) -> Option<Field> {
    Some(match id {
        "comments" => COMMENTS,
        "gallery" => GALLERY,
        "links" => LINKS,
        "toolbox" => TOOLBOX,
        "article.copy-code" => COPY,
        "article.related" => RELATED,
        _ => return None,
    })
}

pub fn validate(id: &str, value: &str) -> Result<String> {
    let spec = field(id).ok_or_else(|| Error::bad_request("此插件没有可配置项"))?;
    if value.chars().any(char::is_control) {
        return Err(Error::bad_request("插件配置不能包含控制字符"));
    }
    let value = value.trim();
    if spec.numeric {
        if !matches!(value, "1" | "2" | "3") {
            return Err(Error::bad_request("推荐文章数量必须为 1 至 3 的整数"));
        }
    } else if value.is_empty() || value.chars().count() > spec.max {
        return Err(Error::bad_request(format!(
            "{}需要 1 至 {} 个字符",
            spec.label, spec.max
        )));
    }
    Ok(value.to_owned())
}

#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
pub struct Options {
    comments_html: Option<String>,
    gallery: Option<String>,
    links: Option<String>,
    toolbox_html: Option<String>,
    pub(crate) copy_buttons: Option<[String; 2]>,
    related: Option<usize>,
}

impl Options {
    pub fn parse(values: &BTreeMap<String, String>) -> Result<Self> {
        let mut options = Self::default();
        for (id, raw) in values {
            let value = validate(id, raw)?;
            match id.as_str() {
                "comments" => options.comments_html = Some(esc(&value)),
                "gallery" => options.gallery = Some(value),
                "links" => options.links = Some(value),
                "toolbox" => options.toolbox_html = Some(esc(&value)),
                "article.copy-code" if value == COPY.default => (),
                "article.copy-code" => {
                    options.copy_buttons = Some(crate::site::article::copy_buttons(&value))
                }
                "article.related" => {
                    options.related = Some(
                        value
                            .parse()
                            .map_err(|_| Error::bad_request("推荐文章数量无效"))?,
                    )
                }
                _ => return Err(Error::bad_request("此插件没有可配置项")),
            }
        }
        Ok(options)
    }

    pub(crate) fn comments_html(&self) -> &str {
        self.comments_html.as_deref().unwrap_or(COMMENTS.default)
    }
    pub(crate) fn toolbox_html(&self) -> &str {
        self.toolbox_html.as_deref().unwrap_or(TOOLBOX.default)
    }
    pub(crate) fn gallery_intro(&self) -> &str {
        self.gallery.as_deref().unwrap_or(GALLERY.default)
    }
    pub(crate) fn links_intro(&self) -> &str {
        self.links.as_deref().unwrap_or(LINKS.default)
    }
    pub(crate) fn related_limit(&self) -> usize {
        self.related.unwrap_or(RELATED.max)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_fields_and_ambiguous_numbers() {
        assert!(Options::parse(&BTreeMap::from([("admin".into(), "text".into())])).is_err());
        for value in ["", "   ", "a\nb", "a\0b", "标题\t", &"字".repeat(25)] {
            assert!(validate("comments", value).is_err());
        }
        assert_eq!(
            validate("comments", &"字".repeat(24))
                .unwrap()
                .chars()
                .count(),
            24
        );
        for value in ["0", "4", "02", "+1", "1.5", "一"] {
            assert!(validate("article.related", value).is_err());
        }
    }

    #[test]
    fn parses_once_and_escapes_only_prepared_html() {
        let options = Options::parse(&BTreeMap::from([
            ("comments".into(), " <标签> ".into()),
            ("toolbox".into(), "A&B".into()),
            ("gallery".into(), "  <text> ".into()),
            ("links".into(), "A&B".into()),
            ("article.copy-code".into(), "复制\"<代码>".into()),
            ("article.related".into(), " 2 ".into()),
        ]))
        .unwrap();
        assert_eq!(options.comments_html(), "&lt;标签&gt;");
        assert_eq!(options.toolbox_html(), "A&amp;B");
        assert_eq!(options.gallery_intro(), "<text>");
        assert_eq!(options.links_intro(), "A&B");
        assert_eq!(options.related_limit(), 2);
        for button in options.copy_buttons.unwrap() {
            assert_eq!(button.matches("复制&quot;&lt;代码&gt;").count(), 2);
        }
    }
}
