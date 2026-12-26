//! Uploaded data never becomes a host path, Rust plugin, HTML template or SQL.
mod api;
mod components;
mod events;
mod render;
#[cfg(test)]
mod tests;
pub(super) use events::reset_receipts;
pub(crate) use events::{Dispatcher, Receipt};
pub(crate) use render::{Plan, admin_page};

use super::{
    PLUGINS,
    manager::{self, Record},
    sandbox::{MAX_WASM_BYTES, Program},
};
use crate::{AppState, Error, Result, kernel::Plugin};
use base64::{Engine, engine::general_purpose::STANDARD};
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    sync::Arc,
};

pub(crate) const MAX_PACKAGE_BYTES: usize = 96 * 1024;
pub(crate) const MAX_PACKAGES: usize = 12;
const SLOTS: [&str; 4] = [
    "home.after-hero",
    "article.before-content",
    "article.after-content",
    "article.after-article",
];

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Package {
    id: String,
    name: String,
    version: String,
    api: u16,
    #[serde(default, deserialize_with = "permissions")]
    permissions: Option<Vec<String>>,
    slot: String,
    requires: Vec<String>,
    wasm: String,
}

// Missing is distinct from null. Legacy packages cannot request capabilities.
fn permissions<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<Vec<String>>, D::Error> {
    Vec::deserialize(d).map(Some)
}

fn zero(n: &u64) -> bool {
    *n == 0
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Stored {
    bundle: String,
    digest: String,
    enabled: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    grants: Vec<String>,
    #[serde(default, skip_serializing_if = "zero")]
    epoch: u64,
}

pub(super) type Bundles = BTreeMap<String, Stored>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Command {
    pub revision: u64,
    pub id: String,
    pub action: String,
    bundle: Option<String>,
    digest: Option<String>,
    confirm: Option<String>,
    grant_site: Option<String>,
    grant_posts: Option<String>,
    grant_components: Option<String>,
    grant_admin: Option<String>,
    grant_event_posts: Option<String>,
    grant_event_comments: Option<String>,
    grant_event_links: Option<String>,
    _csrf: Option<String>,
}

#[derive(Clone)]
#[cfg_attr(test, derive(Default))]
pub(crate) struct Info {
    pub api: u16,
    pub permissions: Vec<String>,
    pub grants: Vec<String>,
    pub events: Vec<Receipt>,
    epoch: u64,
    pub id: String,
    pub name: String,
    pub version: String,
    pub slot: String,
    pub requires: Vec<String>,
    pub dependents: Vec<String>,
    pub digest: String,
    pub enabled: bool,
    pub bytes: usize,
}

pub(crate) struct Preview {
    pub revision: u64,
    pub previous: Option<String>,
    pub bundle: String,
    pub info: Info,
}

pub(crate) struct Panel {
    pub revision: u64,
    pub entries: Vec<Info>,
    pub history: Vec<Record>,
}

#[derive(Clone)]
struct Loaded {
    info: Info,
    program: Option<Arc<Program>>,
}

// One immutable instance per generation. The uploaded bytes live only in the
// control plane. Normal requests see a pair of preselected rendering plans.
#[derive(Default)]
pub(crate) struct Library {
    revision: u64,
    native: BTreeSet<&'static str>,
    entries: BTreeMap<String, Loaded>,
    pub(crate) home: Option<Plan>,
    pub(crate) articles: Option<Plan>,
    listeners: events::Listeners,
}

fn valid_id(id: &str) -> bool {
    id.len() <= 40
        && id.strip_prefix("ext.").is_some_and(|suffix| {
            suffix
                .as_bytes()
                .first()
                .is_some_and(u8::is_ascii_lowercase)
                && suffix
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
}

fn version(raw: &str) -> Result<Version> {
    Version::parse(raw)
        .ok()
        .filter(|v| v.pre.is_empty() && v.build.is_empty())
        .ok_or_else(|| Error::bad_request("版本号应使用稳定版本格式，例如 1.0.0"))
}

fn parse(bytes: &[u8]) -> Result<(Info, Vec<u8>)> {
    if bytes.len() > MAX_PACKAGE_BYTES {
        return Err(Error::bad_request("插件包超过 96 KiB"));
    }
    let p: Package = serde_json::from_slice(bytes)
        .map_err(|_| Error::bad_request("插件包格式错误，请检查 JSON 字段"))?;
    if !valid_id(&p.id) || PLUGINS.iter().any(|native| native.id == p.id) {
        return Err(Error::bad_request(
            "插件标识需以 ext. 开头，后接小写字母、数字或短横线",
        ));
    }
    if p.name.trim().is_empty()
        || p.name.chars().count() > 48
        || p.name.chars().any(char::is_control)
    {
        return Err(Error::bad_request("插件名应为 1 至 48 个可显示字符"));
    }
    version(&p.version)?;
    if !matches!((p.api, &p.permissions), (1, None) | (2, Some(_)))
        || !(SLOTS.contains(&p.slot.as_str()) || p.api == 2 && p.slot == "none")
    {
        return Err(Error::bad_request("插件接口版本或显示位置不受支持"));
    }
    let permissions = p.permissions.unwrap_or_default();
    api::validate(&permissions)?;
    let mut seen = BTreeSet::new();
    if p.requires.len() > 8
        || p.requires.iter().any(|id| {
            id == &p.id
                || !seen.insert(id)
                || !(valid_id(id) || PLUGINS.iter().any(|native| native.id == id))
        })
    {
        return Err(Error::bad_request("插件依赖无效、重复或超过 8 项"));
    }
    let wasm = STANDARD
        .decode(p.wasm)
        .map_err(|_| Error::bad_request("模块编码无效"))?;
    if wasm.is_empty() || wasm.len() > MAX_WASM_BYTES {
        return Err(Error::bad_request("模块不能为空或超过 64 KiB"));
    }
    Ok((
        Info {
            api: p.api,
            permissions,
            grants: Vec::new(),
            events: Vec::new(),
            epoch: 0,
            id: p.id,
            name: p.name.trim().to_owned(),
            version: p.version,
            slot: p.slot,
            requires: p.requires,
            dependents: Vec::new(),
            digest: hex::encode(Sha256::digest(bytes)),
            enabled: true,
            bytes: wasm.len(),
        },
        wasm,
    ))
}

fn compile(info: &Info, wasm: &[u8]) -> Result<Arc<Program>> {
    let program = Program::compile(wasm)?;
    let sample = if info.slot == "home.after-hero" {
        "/"
    } else {
        "/posts/example"
    };
    if info.api == 1 {
        program.render(&render::input("示例标题", sample))?;
    } else {
        api::probe(&program, info, sample)?;
    }
    Ok(Arc::new(program))
}

impl Stored {
    fn bytes(&self) -> Result<Vec<u8>> {
        if self.bundle.len() > MAX_PACKAGE_BYTES * 4 / 3 {
            return Err(Error::bad_request("插件包超过大小上限"));
        }
        let raw = STANDARD
            .decode(&self.bundle)
            .map_err(|_| Error::bad_request("插件包编码无效"))?;
        if self.digest != hex::encode(Sha256::digest(&raw)) {
            return Err(Error::bad_request("文件摘要不匹配，请重新检查插件包"));
        }
        Ok(raw)
    }
}

// Validate the complete graph, including disabled entries. This prevents
// orphaning a disabled dependent on uninstall or introducing dormant cycles.
fn resolve<'a>(
    native: &BTreeSet<&'static str>,
    entries: impl Iterator<Item = &'a Info>,
) -> Result<Vec<&'a str>> {
    let all: BTreeMap<_, _> = entries.map(|p| (p.id.as_str(), p)).collect();
    if all.len() > MAX_PACKAGES {
        return Err(Error::bad_request("最多安装 12 个第三方插件"));
    }
    for p in all.values() {
        for dep in &p.requires {
            let enabled = match all.get(dep.as_str()) {
                Some(other) => other.enabled,
                None if PLUGINS.iter().any(|n| n.id == dep) => native.contains(dep.as_str()),
                None => {
                    return Err(Error::bad_request(format!(
                        "插件 {} 仍依赖 {dep}，请先处理依赖关系",
                        p.id
                    )));
                }
            };
            if p.enabled && !enabled {
                return Err(Error::bad_request(format!("插件 {} 需要启用 {dep}", p.id)));
            }
        }
    }
    let mut order = Vec::with_capacity(all.len());
    while order.len() < all.len() {
        let next = all.iter().find(|(id, p)| {
            !order.contains(*id)
                && p.requires
                    .iter()
                    .all(|dep| !all.contains_key(dep.as_str()) || order.contains(&dep.as_str()))
        });
        let Some((&id, _)) = next else {
            return Err(Error::bad_request("第三方插件存在循环依赖"));
        };
        order.push(id);
    }
    Ok(order)
}

impl Library {
    pub(crate) fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub(super) fn dependents(&self, id: &str) -> Vec<String> {
        self.entries
            .values()
            .filter(|p| p.info.requires.iter().any(|d| d == id))
            .map(|p| p.info.id.clone())
            .collect()
    }

    pub(super) fn build(
        revision: u64,
        active: &[Plugin],
        stored: &Bundles,
        previous: Option<&Self>,
        changed: Option<&HashSet<&str>>,
    ) -> Result<Self> {
        if stored.len() > MAX_PACKAGES {
            return Err(Error::bad_request("最多安装 12 个第三方插件"));
        }
        let native = active.iter().map(|p| p.id).collect();
        let mut entries = BTreeMap::new();
        for (id, raw) in stored {
            let bytes = raw.bytes()?;
            let mut loaded = if let Some(old) = previous.and_then(|p| p.entries.get(id))
                && old.info.digest == raw.digest
                && old.info.enabled == raw.enabled
                && old.info.grants == raw.grants
                && old.info.epoch == raw.epoch
                && !changed.is_some_and(|events| events.contains(id.as_str()))
            {
                old.clone()
            } else {
                let (mut info, wasm) = parse(&bytes)?;
                if info.id != *id {
                    return Err(Error::bad_request("插件标识不一致"));
                }
                if (info.api == 2) != (raw.epoch > 0) || raw.epoch > revision {
                    return Err(Error::bad_request("插件授权版本无效"));
                }
                info.epoch = raw.epoch;
                info.authorize(raw.grants.clone())?;
                // A list operation never executes a guest. A disabled module
                // is only probed when its replacement is submitted for review.
                // No compiled code for it survives deactivation.
                let program = if changed.is_none() {
                    Program::compile(&wasm)?;
                    None
                } else if raw.enabled {
                    Some(compile(&info, &wasm)?)
                } else {
                    if previous
                        .and_then(|p| p.entries.get(id))
                        .is_some_and(|old| old.info.digest != raw.digest)
                    {
                        compile(&info, &wasm)?;
                    }
                    None
                };
                Loaded { info, program }
            };
            loaded.info.enabled = raw.enabled;
            entries.insert(id.clone(), loaded);
        }
        let order = resolve(&native, entries.values().map(|p| &p.info))?;
        let enabled = order
            .iter()
            .map(|id| &entries[*id])
            .filter(|p| p.program.is_some());
        let home = Plan::new(enabled.clone().filter(|p| p.info.slot == SLOTS[0]));
        let articles = Plan::new(
            enabled
                .clone()
                .filter(|p| SLOTS[1..].contains(&p.info.slot.as_str())),
        );
        let listeners = events::Listeners::new(enabled);
        Ok(Self {
            revision,
            native,
            entries,
            home,
            articles,
            listeners,
        })
    }

    fn check(&self, info: &mut Info) -> Result<Option<String>> {
        let previous = self.entries.get(&info.id);
        if let Some(old) = previous {
            if version(&info.version)? <= version(&old.info.version)? {
                return Err(Error::bad_request("升级包的版本必须高于当前版本"));
            }
            info.enabled = old.info.enabled;
            info.grants = old
                .info
                .grants
                .iter()
                .filter(|g| info.permissions.contains(g))
                .cloned()
                .collect();
        }
        info.dependents = self.dependents(&info.id);
        resolve(
            &self.native,
            self.entries
                .values()
                .filter(|p| p.info.id != info.id)
                .map(|p| &p.info)
                .chain(std::iter::once(&*info)),
        )?;
        Ok(previous.map(|p| p.info.version.clone()))
    }

    pub(super) fn panel(&self, history: &[Record]) -> Panel {
        Panel {
            revision: self.revision,
            entries: self
                .entries
                .values()
                .map(|p| {
                    let mut info = p.info.clone();
                    info.dependents = self.dependents(&info.id);
                    info
                })
                .collect(),
            history: history
                .iter()
                .filter(|r| r.id.starts_with("ext."))
                .cloned()
                .collect(),
        }
    }

    pub(crate) fn list(&self) {
        for p in self.entries.values().map(|p| &p.info) {
            let status = if p.enabled { "enabled" } else { "disabled" };
            println!(
                "{status}\t{}\t{}\tapi={}\twasm\trequires=[{}]",
                p.id,
                p.version,
                p.api,
                p.requires.join(",")
            );
        }
    }
}

pub(crate) async fn panel(state: &AppState) -> Result<Panel> {
    let mut panel = manager::package_panel(state)?;
    events::populate(state, &mut panel.entries).await?;
    Ok(panel)
}

pub(crate) async fn preview(state: &AppState, body: &[u8]) -> Result<Preview> {
    if body.len() > MAX_PACKAGE_BYTES {
        return Err(Error::bad_request("插件包过大"));
    }
    let permit = state.wasm_cpu.clone().try_acquire_owned().map_err(|_| {
        Error::new(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "插件检查繁忙，请稍后重试",
        )
    })?;
    let library = state.packages.clone();
    let bytes = body.to_vec();
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let (mut info, wasm) = parse(&bytes)?;
        let previous = library.check(&mut info)?;
        compile(&info, &wasm)?;
        Ok(Preview {
            revision: library.revision,
            info,
            previous,
            bundle: STANDARD.encode(bytes),
        })
    })
    .await
    .map_err(|_| Error::internal())?
}

impl Command {
    pub(super) fn apply(self, current: &Library, stored: &mut Bundles) -> Result<()> {
        if !valid_id(&self.id) {
            return Err(Error::bad_request("第三方插件标识无效"));
        }
        let action = self.action.as_str();
        let grants = self.grants()?;
        let epoch = self.revision.checked_add(1).ok_or_else(Error::internal)?;
        if action == "install" || action == "upgrade" {
            let missing = || Error::bad_request("请重新上传并检查插件包");
            let mut raw = Stored {
                bundle: self.bundle.ok_or_else(missing)?,
                digest: self.digest.ok_or_else(missing)?,
                enabled: true,
                grants: Vec::new(),
                epoch: 0,
            };
            let (mut info, _) = parse(&raw.bytes()?)?;
            if info.id != self.id
                || self.confirm.is_some()
                || current.check(&mut info)?.is_some() != (action == "upgrade")
            {
                return Err(Error::bad_request("插件包与本次安装操作不匹配"));
            }
            raw.enabled = info.enabled;
            info.authorize(grants)?;
            raw.grants = info.grants;
            if info.api == 2 {
                raw.epoch = epoch;
            }
            stored.insert(self.id, raw);
            return Ok(());
        }
        if self.bundle.is_some()
            || self.digest.is_some()
            || (action != "uninstall" && self.confirm.is_some())
            || (action != "permissions" && !grants.is_empty())
        {
            return Err(Error::bad_request("插件操作参数无效"));
        }
        let p = stored
            .get_mut(&self.id)
            .ok_or_else(|| Error::bad_request("插件未安装"))?;
        if p.epoch != 0 {
            p.epoch = epoch;
        }
        match action {
            "permissions" if p.epoch != 0 => {
                let info = &current
                    .entries
                    .get(&self.id)
                    .ok_or_else(Error::internal)?
                    .info;
                info.check_grants(&grants)?;
                p.grants = grants;
            }
            "enable" if !p.enabled => p.enabled = true,
            "disable" if p.enabled => p.enabled = false,
            "restart" if p.enabled => (),
            "uninstall" if self.confirm.as_deref() == Some("1") => {
                stored.remove(&self.id);
            }
            _ => return Err(Error::bad_request("请检查插件状态和操作确认")),
        }
        Ok(())
    }
}

pub(crate) async fn change(state: &AppState, command: Command, actor: i64) -> Result<()> {
    manager::change_package(state, command, actor).await
}
