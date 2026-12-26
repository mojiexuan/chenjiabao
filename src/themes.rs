//! Trusted, embedded SSR themes. The generated renderers only receive escaped
//! values or HTML from existing Rust components. No runtime template parsing.
use crate::{AppState, Error, Result, kernel::Event};

pub const DEFAULT_ID: &str = "paper";
pub struct Theme {
    pub id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub preview: [&'static str; 3],
    pub sheet: &'static str,
    pub shell: fn(&Shell<'_>) -> String,
    pub hero: fn(&Hero<'_>) -> String,
    pub article: fn(&Article<'_>) -> String,
    pub footer: fn(&Footer<'_>) -> String,
}

include!(concat!(env!("OUT_DIR"), "/themes.rs"));

impl Theme {
    pub fn is_default(&self) -> bool {
        self.id == DEFAULT_ID
    }

    // The base theme keeps its original markup, including plugin roots.
    pub fn attr(&self, themed: &'static str) -> &'static str {
        if self.is_default() { "" } else { themed }
    }
}

pub fn default_theme() -> &'static Theme {
    // buildThemes enforces the base theme and emits it first.
    &ALL[0]
}

pub fn find(id: &str) -> Option<&'static Theme> {
    ALL.iter().find(|theme| theme.id == id)
}

pub fn configured(name: &str) -> std::result::Result<&'static Theme, String> {
    match name.trim() {
        "" => Ok(default_theme()),
        id => find(id)
            .ok_or_else(|| format!("CMS_THEME 指定的主题 {id:?} 不存在，可用 --list-themes 检查")),
    }
}

pub async fn activate(state: &AppState, id: &str) -> Result<()> {
    let theme = find(id).ok_or_else(|| Error::bad_request("主题不存在"))?;
    sqlx::query(
        "INSERT INTO site_settings(key,value) VALUES ('siteTheme',$1)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .bind(theme.id)
    .execute(&state.db)
    .await?;
    state.emit(Event::AdminChanged {
        resource: "themes",
        id: None,
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_registered_themes_can_be_selected() {
        assert_eq!(default_theme().id, DEFAULT_ID);
        assert_eq!(configured(" ").unwrap().id, DEFAULT_ID);
        for theme in ALL {
            assert_eq!(find(theme.id).unwrap().name, theme.name);
        }
        for unknown in ["../jade", "Jade", "paper.css", "https://example.invalid"] {
            assert!(configured(unknown).is_err());
        }
    }

    #[test]
    fn dynamic_values_are_never_parsed_as_template_instructions() {
        let input = Footer {
            tagline: "{{mail}}",
            mail: "<span>email</span>",
            nav: "",
            glyphs: "",
            seal: "",
            year: "2026",
            name: "&lt;name&gt;",
            legal: "",
        };
        for theme in ALL {
            let html = (theme.footer)(&input);
            assert!(html.contains("{{mail}}"));
            assert!(html.contains("&lt;name&gt;"));
            assert_eq!(html.matches(input.mail).count(), 1);
        }
    }
}
