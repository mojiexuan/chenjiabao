//! Uploaded data never becomes a host path, Rust plugin, HTML template or SQL.
mod api;
mod archive;
mod components;
mod events;
mod isolation;
mod recovery;
mod render;
mod routes;
mod runtime;
mod signature;
#[cfg(test)]
mod tests;
pub(crate) use archive::unpack_theme;
pub(crate) use events::Receipt;
pub(super) use events::{dispatch, reset_receipts};
pub(super) use isolation::{clear_fault, restore_faults};
pub(super) use recovery::{decode_bundles, encode_bundles};
pub(crate) use render::{Plan, admin_page};
pub(crate) use routes::router;
pub(super) use runtime::{reconfigure, start_tasks};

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
const SLOTS: [&str; 5] = [
    "home.after-hero",
    "article.before-content",
    "article.after-content",
    "article.after-article",
    "article.share",
];

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Package {
    id: String,
    name: String,
    version: String,
    api: u16,
    #[serde(default, deserialize_with = "present")]
    permissions: Option<Vec<String>>,
    #[serde(default, deserialize_with = "present")]
    routes: Option<Vec<String>>,
    #[serde(default, deserialize_with = "present", rename = "intervalSeconds")]
    interval: Option<u32>,
    slot: String,
    requires: Vec<String>,
    #[serde(default, deserialize_with = "present")]
    wasm: Option<String>,
}

// Missing is distinct from null. Legacy packages cannot request capabilities.
fn present<'de, T: Deserialize<'de>, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

fn zero(n: &u64) -> bool {
    *n == 0
}

// Store a single immutable ZIP. Never nest archives or copy old grants.
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Previous {
    bundle: String,
    digest: String,
    version: String,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Stored {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    previous: Option<Previous>,
    #[serde(skip)]
    malformed: Option<serde_json::Value>,
    #[serde(skip)]
    fault: Option<String>,
    bundle: String,
    digest: String,
    enabled: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    grants: Vec<String>,
    #[serde(default, skip_serializing_if = "zero")]
    epoch: u64,
}

pub(super) type Bundles = BTreeMap<String, Stored>;

#[derive(Default, Deserialize)]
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
    grant_routes: Option<String>,
    grant_storage: Option<String>,
    grant_tasks: Option<String>,
    grant_share: Option<String>,
    _csrf: Option<String>,
}

#[derive(Clone, Default)]
pub(crate) struct Info {
    pub signer: Option<String>,
    pub rollback: Option<String>,
    pub fault: Option<String>,
    pub broken: bool,
    pub api: u16,
    pub permissions: Vec<String>,
    pub routes: Vec<String>,
    pub interval: Option<u32>,
    pub last_task: Option<(String, String)>,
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
    pub storage_error: bool,
    pub revision: u64,
    pub entries: Vec<Info>,
    pub history: Vec<Record>,
}

#[derive(Clone)]
struct Loaded {
    info: Info,
    program: Option<Arc<Program>>,
    guard: isolation::Guard,
}

// One immutable instance per generation. The uploaded bytes live only in the
// control plane. Normal requests see a pair of preselected rendering plans.
#[derive(Default)]
pub(crate) struct Library {
    pub(super) storage_error: bool,
    revision: u64,
    native: BTreeSet<&'static str>,
    entries: BTreeMap<String, Loaded>,
    pub(crate) home: Option<Plan>,
    pub(crate) articles: Option<Plan>,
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

// The compatibility path is used exclusively for existing database rows.
fn parse(bytes: &[u8]) -> Result<(Info, Vec<u8>)> {
    if bytes.starts_with(b"PK") {
        return parse_zip(bytes);
    }
    if signature::required() {
        return Err(Error::bad_request("签名策略禁止加载旧版未签名插件"));
    }
    parse_parts(bytes, bytes, None)
}

fn parse_zip(bytes: &[u8]) -> Result<(Info, Vec<u8>)> {
    let (unsigned, signer) = signature::verify(bytes)?;
    let (manifest, wasm) = archive::unpack(&unsigned)?;
    let (mut info, wasm) = parse_parts(bytes, &manifest, Some(wasm))?;
    info.signer = signer;
    Ok((info, wasm))
}

fn parse_parts(bytes: &[u8], manifest: &[u8], module: Option<Vec<u8>>) -> Result<(Info, Vec<u8>)> {
    if bytes.len() > MAX_PACKAGE_BYTES {
        return Err(Error::bad_request("插件包超过 96 KiB"));
    }
    let p: Package = serde_json::from_slice(manifest)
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
    runtime::validate(&permissions, &p.slot, p.routes.as_deref(), p.interval)?;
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
    let wasm = match (module, p.wasm) {
        (Some(wasm), None) => wasm,
        (None, Some(encoded)) => STANDARD
            .decode(encoded)
            .map_err(|_| Error::bad_request("模块编码无效"))?,
        _ => {
            return Err(Error::bad_request(
                "请单独提供 plugin.wasm，清单不能包含 wasm 字段",
            ));
        }
    };
    if wasm.is_empty() || wasm.len() > MAX_WASM_BYTES {
        return Err(Error::bad_request("模块不能为空或超过 64 KiB"));
    }
    Ok((
        Info {
            fault: None,
            broken: false,
            signer: None,
            rollback: None,
            api: p.api,
            permissions,
            routes: p.routes.unwrap_or_default(),
            interval: p.interval,
            last_task: None,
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
        if self.malformed.is_some() {
            return Err(Error::bad_request("插件存储记录格式无效"));
        }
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
    if all
        .values()
        .filter(|p| p.enabled && p.allows(api::SHARE))
        .count()
        > 1
    {
        return Err(Error::bad_request(
            "只允许一个已启用的插件替换文章分享区，请先撤销原授权",
        ));
    }
    for p in all.values() {
        for dep in &p.requires {
            let enabled = match all.get(dep.as_str()) {
                Some(other) => other.enabled || other.broken,
                None if PLUGINS.iter().any(|n| n.id == dep) => native.contains(dep.as_str()),
                None => {
                    return Err(Error::bad_request(format!(
                        "插件 {} 仍依赖 {dep}，请先处理依赖关系",
                        p.id
                    )));
                }
            };
            if p.enabled && p.fault.is_none() && !enabled {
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

    fn check(&self, info: &mut Info, rollback: bool) -> Result<Option<String>> {
        let previous = self.entries.get(&info.id);
        if let Some(old) = previous {
            if old.info.broken {
                return Err(Error::bad_request("请先卸载损坏的插件，再重新安装"));
            }
            if old.info.signer.is_some() && info.signer.is_none() {
                return Err(Error::bad_request("已签名插件只能切换到受信任的签名包"));
            }
            if !rollback && version(&info.version)? <= version(&old.info.version)? {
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
        if info
            .requires
            .iter()
            .any(|id| self.entries.get(id).is_some_and(|p| p.guard.blocked()))
        {
            return Err(Error::bad_request("依赖的插件已隔离，请先修复依赖"));
        }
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
            storage_error: self.storage_error,
            revision: self.revision,
            entries: self
                .entries
                .values()
                .map(|p| {
                    let mut info = p.info.clone();
                    info.fault = p.guard.reason().or(info.fault);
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
        if self.storage_error {
            eprintln!("第三方插件存储异常，已暂停加载或变更");
        }
        for entry in self.entries.values() {
            let p = &entry.info;
            let status = if entry.guard.blocked() {
                "quarantined"
            } else if p.enabled {
                "enabled"
            } else {
                "disabled"
            };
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
    runtime::populate(state, &mut panel.entries).await?;
    Ok(panel)
}

pub(crate) async fn preview(state: &AppState, body: &[u8]) -> Result<Preview> {
    if state.packages.storage_error {
        return Err(Error::bad_request("插件存储异常，请先修复"));
    }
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
        let (mut info, wasm) = isolation::protect(|| parse_zip(&bytes))?;
        let previous = library.check(&mut info, false)?;
        isolation::protect(|| compile(&info, &wasm))?;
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
    pub(super) fn retry(id: String, revision: u64) -> Self {
        Self {
            id,
            revision,
            action: "restart".into(),
            ..Self::default()
        }
    }
    pub(super) fn apply(self, current: &Library, stored: &mut Bundles) -> Result<()> {
        if !valid_id(&self.id) {
            return Err(Error::bad_request("第三方插件标识无效"));
        }
        let action = self.action.as_str();
        if action != "uninstall" && current.entries.get(&self.id).is_some_and(|p| p.info.broken) {
            return Err(Error::bad_request("请先卸载损坏的插件"));
        }
        let grants = self.grants()?;
        let epoch = self.revision.checked_add(1).ok_or_else(Error::internal)?;
        if action == "install" || action == "upgrade" {
            let missing = || Error::bad_request("请重新上传并检查插件包");
            let mut raw = Stored {
                bundle: self.bundle.ok_or_else(missing)?,
                digest: self.digest.ok_or_else(missing)?,
                enabled: true,
                grants: Vec::new(),
                epoch,
                ..Stored::default()
            };
            let (mut info, _) = isolation::protect(|| parse_zip(&raw.bytes()?))?;
            if info.id != self.id
                || self.confirm.is_some()
                || current.check(&mut info, false)?.is_some() != (action == "upgrade")
            {
                return Err(Error::bad_request("插件包与本次安装操作不匹配"));
            }
            raw.enabled = info.enabled;
            info.authorize(grants)?;
            raw.grants = info.grants;
            if action == "upgrade" {
                let old = stored.get(&self.id).ok_or_else(Error::internal)?;
                let active = &current
                    .entries
                    .get(&self.id)
                    .ok_or_else(Error::internal)?
                    .info;
                if old.digest == active.digest
                    && old.bytes()?.starts_with(b"PK")
                    && (info.signer.is_none() || active.signer.is_some())
                {
                    raw.previous = Some(Previous {
                        bundle: old.bundle.clone(),
                        digest: old.digest.clone(),
                        version: active.version.clone(),
                    });
                }
            }
            stored.insert(self.id, raw);
            return Ok(());
        }
        if self.bundle.is_some()
            || self.digest.is_some()
            || (!matches!(action, "uninstall" | "rollback") && self.confirm.is_some())
            || (action != "permissions" && !grants.is_empty())
        {
            return Err(Error::bad_request("插件操作参数无效"));
        }
        let p = stored
            .get_mut(&self.id)
            .ok_or_else(|| Error::bad_request("插件未安装"))?;
        p.epoch = epoch;
        p.fault = None;
        match action {
            "permissions"
                if current
                    .entries
                    .get(&self.id)
                    .is_some_and(|p| p.info.api == 2) =>
            {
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
            "rollback" if self.confirm.as_deref() == Some("1") => {
                let old = p
                    .previous
                    .take()
                    .ok_or_else(|| Error::bad_request("没有可回退的插件包"))?;
                let mut target = Stored {
                    bundle: old.bundle,
                    digest: old.digest,
                    epoch,
                    enabled: p.enabled,
                    ..Default::default()
                };
                let (mut info, _) = isolation::protect(|| parse_zip(&target.bytes()?))?;
                if info.id != self.id
                    || info.version != old.version
                    || current.check(&mut info, true)?.is_none()
                {
                    return Err(Error::bad_request("回退包与当前插件不匹配"));
                }
                // check() only carries forward currently granted capabilities
                // which the restored manifest actually declares.
                target.grants = info.grants;
                *p = target;
            }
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
