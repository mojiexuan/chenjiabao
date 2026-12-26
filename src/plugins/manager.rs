//! Management plane for the trusted, compiled-in plugin catalog.
mod live;
pub(crate) use live::{Live, Manager, change, change_package, configured, package_panel, panel};

use super::{PLUGINS, SEARCH_DEFAULT, options, packages};
use crate::{
    Error, Result,
    kernel::{Kernel, Lifecycle, Plugin, Registry},
};
use axum::http::StatusCode;
use chrono::{FixedOffset, Utc};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    env,
};

pub(super) struct Policy {
    pub disabled: Vec<String>,
    pub provider: String,
}

impl Policy {
    pub fn environment() -> Self {
        let provider = env::var("CMS_SEARCH_PROVIDER").unwrap_or_default();
        Self {
            disabled: env::var("CMS_DISABLED_PLUGINS")
                .unwrap_or_default()
                .split(',')
                .map(str::trim)
                .filter(|id| !id.is_empty())
                .map(str::to_owned)
                .collect(),
            provider: match provider.trim() {
                "" => SEARCH_DEFAULT,
                id => id,
            }
            .to_owned(),
        }
    }

    fn locked(&self, plugin: &Plugin) -> Option<&'static str> {
        if !plugin.optional {
            Some("系统必需")
        } else if plugin.id == self.provider {
            Some("当前搜索服务")
        } else if self.disabled.iter().any(|id| id == plugin.id) {
            Some("启动配置已停用")
        } else {
            None
        }
    }

    fn disabled_ids(&self, config: &Config) -> std::result::Result<String, String> {
        // A stored ID is one ID, never a second comma-separated list.
        for id in &config.disabled {
            if !PLUGINS.iter().any(|p| p.id == id) {
                return Err(format!("配置中存在未知插件 {id}"));
            }
        }
        Ok(self
            .disabled
            .iter()
            .chain(&config.disabled)
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join(","))
    }

    fn kernel(&self, config: &Config) -> std::result::Result<Kernel, String> {
        Registry::new(PLUGINS).build(&self.disabled_ids(config)?, &self.provider)
    }

    fn restore(&self, config: &mut Config) -> Result<(Kernel, Lifecycle)> {
        let disabled = self.disabled_ids(config).map_err(Error::bad_request)?;
        let (kernel, lifecycle) = Registry::new(PLUGINS)
            .restore(&disabled, &self.provider, &config.values)
            .map_err(Error::bad_request)?;
        // Reflect quarantined plugins in the panel without persisting
        // environment-only restrictions as administrator preferences.
        for plugin in &kernel.disabled {
            if !self.disabled.iter().any(|id| id == plugin.id) {
                config.disabled.insert(plugin.id.to_owned());
            }
        }
        Ok((kernel, lifecycle))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Command {
    pub id: String,
    pub revision: u64,
    action: String,
    value: Option<String>,
    _csrf: Option<String>,
}

pub(crate) struct Panel {
    pub revision: u64,
    pub entries: Vec<Entry>,
    pub history: Vec<Record>,
}
pub(crate) struct Entry {
    pub quarantined: bool,
    pub plugin: Plugin,
    pub system: bool,
    pub enabled: bool,
    pub lock: Option<&'static str>,
    pub dependents: Vec<String>,
    pub field: Option<options::Field>,
    pub value: String,
    pub custom: bool,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Record {
    pub revision: u64,
    pub id: String,
    pub action: String,
    pub actor: i64,
    pub at: String,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Config {
    #[serde(skip)]
    retry: Option<String>,
    #[serde(skip)]
    storage_error: bool,
    #[serde(skip)]
    invalid_center: bool,
    #[serde(skip)]
    bundles: packages::Bundles,
    revision: u64,
    disabled: BTreeSet<String>,
    values: BTreeMap<String, String>,
    history: Vec<Record>,
}

const HISTORY_LIMIT: usize = 30;

fn stale() -> Error {
    Error::new(StatusCode::CONFLICT, "插件配置已变更，请检查最新状态后重试")
}

impl Config {
    fn panel(&self, policy: &Policy, guests: &packages::Library) -> Panel {
        let entries = PLUGINS
            .iter()
            .map(|&plugin| {
                let id = plugin.id;
                let field = options::field(id);
                let custom = self.values.get(id);
                Entry {
                    quarantined: false,
                    plugin,
                    system: !plugin.optional || id == policy.provider,
                    enabled: !self.disabled.contains(id)
                        && !policy.disabled.iter().any(|p| p == id),
                    lock: policy.locked(&plugin),
                    dependents: PLUGINS
                        .iter()
                        .filter(|p| p.requires.contains(&id))
                        .map(|p| p.id.to_owned())
                        .chain(guests.dependents(id))
                        .collect(),
                    field,
                    value: custom
                        .cloned()
                        .unwrap_or_else(|| field.map_or("", |f| f.default).to_owned()),
                    custom: custom.is_some(),
                }
            })
            .collect();
        Panel {
            revision: self.revision,
            entries,
            history: self
                .history
                .iter()
                .filter(|r| !r.id.starts_with("ext."))
                .cloned()
                .collect(),
        }
    }

    fn update(&mut self, policy: &Policy, command: Command, actor: i64) -> Result<()> {
        if command.revision != self.revision {
            return Err(stale());
        }
        let Command {
            id, action, value, ..
        } = command;
        let p = PLUGINS
            .iter()
            .find(|p| p.id == id)
            .ok_or_else(|| Error::bad_request("未知插件"))?;
        if let Some(reason) = policy.locked(p) {
            return Err(Error::bad_request(format!("插件 {id} 无法修改，{reason}")));
        }
        if action != "configure" && value.is_some() {
            return Err(Error::bad_request("此操作不接受配置值"));
        }
        match action.as_str() {
            "enable" => {
                if !self.disabled.remove(&id) {
                    return Err(Error::bad_request("插件已经启用"));
                }
            }
            "disable" => {
                if !self.disabled.insert(id.clone()) {
                    return Err(Error::bad_request("插件已经停用"));
                }
            }
            "restart" => {
                if self.disabled.contains(&id) {
                    return Err(Error::bad_request("请先启用插件"));
                }
            }
            "configure" => {
                let v = options::validate(&id, value.as_deref().unwrap_or_default())?;
                if options::field(&id).is_some_and(|f| f.default == v) {
                    self.values.remove(&id);
                } else {
                    self.values.insert(id.clone(), v);
                }
            }
            "reset" if options::field(&id).is_some() => {
                self.values.remove(&id);
            }
            _ => return Err(Error::bad_request("无效的插件操作")),
        }
        self.record(id, action, actor)
    }

    fn record(&mut self, id: String, action: String, actor: i64) -> Result<()> {
        self.revision = self.revision.checked_add(1).ok_or_else(Error::internal)?;
        self.history.insert(
            0,
            Record {
                revision: self.revision,
                id,
                action,
                actor,
                at: Utc::now()
                    .with_timezone(&FixedOffset::east_opt(8 * 3600).unwrap())
                    .format("%Y-%m-%d %H:%M:%S")
                    .to_string(),
            },
        );
        self.history.truncate(HISTORY_LIMIT);
        Ok(())
    }
}
