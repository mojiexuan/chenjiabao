use crate::{
    AppState, Error, Result,
    kernel::Modules,
    themes::{self, Theme},
};
use moka::future::Cache;
use serde_json::{Value, json};
use std::{
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

pub fn defaults(modules: Modules) -> Value {
    let mut data = json!({
      "siteName":"码界轩","siteDescription":"代码笔墨，心若星河，创意通灵。","siteUrl":"","siteKeywords":"",
      "authorName":"","authorBio":"","heroMotto":"天行健，君子以自强不息",
      "heroIntro":"少年的肩膀，就该这样才对嘛，什么家国仇恨，浩然正气的，都不要急，先挑起清风明月杨柳依依和草长莺飞，少年郎的肩头，本就应当满是完美的事物啊。",
      "aboutIntro":"","aboutPreface":"","defaultOgImage":"","footerTagline":"与亲近之人不要说气话，不要说反话，不要不说话。",
      "footerText":"用 Rust 与 Askama 构建","icpNumber":"","icpUrl":"https://beian.miit.gov.cn/","policeNumber":"","policeUrl":"",
      "commentsEnabled":true,"commentsRequireApproval":true,"linkApplyEnabled":true,"notifyEmail":"","analyticsScript":""
    });
    if (!modules.comments() || !modules.links())
        && let Some(fields) = data.as_object_mut()
    {
        fields.retain(|key, _| modules.setting_enabled(key));
    }
    data
}

#[derive(Clone)]
pub struct Settings {
    pub values: Arc<Value>,
    pub theme: &'static Theme,
    pub(crate) theme_pack: Option<Arc<themes::Pack>>,
}

// Coalesce concurrent reads of both settings and theme. The generation key
// prevents a query started before a switch from repopulating the current entry.
pub struct SettingsCache {
    fallback: &'static Theme,
    generation: AtomicU64,
    entries: Cache<u64, Settings>,
}

impl SettingsCache {
    pub fn new(fallback: &'static Theme) -> Self {
        Self {
            fallback,
            generation: AtomicU64::new(0),
            entries: Cache::builder()
                .max_capacity(2)
                .time_to_live(Duration::from_secs(5))
                .build(),
        }
    }

    pub fn invalidate(&self) {
        self.generation.fetch_add(1, Ordering::Release);
    }

    pub async fn get(&self, s: &AppState) -> Result<Settings> {
        let generation = self.generation.load(Ordering::Acquire);
        self.entries
            .try_get_with(generation, self.load(s))
            .await
            .map_err(|e: Arc<Error>| (*e).clone())
    }

    async fn load(&self, s: &AppState) -> Result<Settings> {
        let raw: Value = sqlx::query_scalar(
            "SELECT coalesce(jsonb_object_agg(key,value),'{}') FROM site_settings
             WHERE key NOT IN ('pluginCenter','pluginPackages') AND key NOT LIKE 'pluginEvents.%' AND key NOT LIKE 'pluginFault.%'
             AND (key NOT LIKE 'themePack.%' OR key=(SELECT 'themePack.' || value FROM site_settings WHERE key='siteTheme'))",
        )
        .fetch_one(&s.db)
        .await?;
        let mut settings = defaults(s.extensions.modules);
        for (k, v) in settings.as_object_mut().unwrap() {
            if let Some(str) = raw[k].as_str() {
                *v = if v.is_boolean() {
                    json!(str == "1")
                } else {
                    json!(str)
                };
            }
        }
        let (theme, theme_pack) = themes::selected(&raw, self.fallback);
        Ok(Settings {
            values: settings.into(),
            theme,
            theme_pack,
        })
    }
}
