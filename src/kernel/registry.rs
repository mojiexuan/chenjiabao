use super::{
    API_VERSION, AppState, Assembly, Extensions, Module, Modules, Registrar, Registration, Router,
};
use std::{
    collections::{HashMap, HashSet},
    panic::{AssertUnwindSafe, catch_unwind},
};

#[derive(Clone, Copy)]
pub struct Plugin {
    pub id: &'static str,
    pub version: &'static str,
    pub api: u16,
    pub requires: &'static [&'static str],
    pub optional: bool,
    pub(super) module: Option<Module>,
    pub install: fn(&mut Registrar<'_>) -> Registration,
    pub(super) start: Option<super::Start>,
}

impl Plugin {
    pub const fn native(
        id: &'static str,
        requires: &'static [&'static str],
        install: fn(&mut Registrar<'_>) -> Registration,
    ) -> Self {
        Self {
            id,
            module: None,
            version: env!("CARGO_PKG_VERSION"),
            api: API_VERSION,
            requires,
            optional: false,
            install,
            start: None,
        }
    }
    pub const fn optional(mut self) -> Self {
        self.optional = true;
        self
    }

    /// Prepare generation-local resources. Release is deferred until the last
    /// request that can use this instance has completed.
    pub const fn lifecycle(mut self, start: super::Start) -> Self {
        self.start = Some(start);
        self
    }

    /// Business plugins own their public and admin routes as a single unit.
    pub const fn business(
        module: Module,
        requires: &'static [&'static str],
        install: fn(&mut Registrar<'_>) -> Registration,
    ) -> Self {
        Self {
            module: Some(module),
            ..Self::native(module.id(), requires, install).optional()
        }
    }
}

pub struct Kernel {
    pub routes: Router<AppState>,
    pub extensions: Extensions,
    pub active: Vec<Plugin>,
    pub disabled: Vec<Plugin>,
    pub search_provider: &'static str,
}

pub struct Registry<'a> {
    entries: &'a [Plugin],
}

impl<'a> Registry<'a> {
    pub fn new(entries: &'a [Plugin]) -> Self {
        Self { entries }
    }

    /// Resolve and validate every dependency before executing any registration.
    /// Iterate the original list rather than the randomized map for stable ties.
    fn resolve(&self, disabled: &str) -> Result<(Vec<Plugin>, Vec<Plugin>), String> {
        let mut by_id = HashMap::new();
        for entry in self.entries {
            let id = entry.id;
            if id.split('.').any(|part| {
                part.is_empty()
                    || !part
                        .bytes()
                        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
            }) {
                return Err(format!("无效插件标识 {id:?}"));
            }
            if by_id.insert(id, entry).is_some() {
                return Err(format!("重复插件 {id}"));
            }
        }
        let mut off = HashSet::new();
        for id in disabled.split(',').map(str::trim).filter(|s| !s.is_empty()) {
            let p = by_id.get(id).ok_or_else(|| format!("未知插件 {id}"))?;
            if !p.optional {
                return Err(format!("必需插件 {id} 不能停用"));
            }
            off.insert(id);
        }
        let (mut pending, disabled): (Vec<_>, Vec<_>) = self
            .entries
            .iter()
            .copied()
            .partition(|p| !off.contains(p.id));
        for entry in &pending {
            if entry.api != API_VERSION {
                return Err(format!(
                    "插件 {} 需要 API {}，当前为 {API_VERSION}",
                    entry.id, entry.api
                ));
            }
            for &dep in entry.requires {
                if !by_id.contains_key(dep) || off.contains(dep) {
                    return Err(format!("插件 {} 缺少已启用的依赖 {dep}", entry.id));
                }
            }
        }
        let mut active = Vec::with_capacity(pending.len());
        let mut ready = HashSet::new();
        while !pending.is_empty() {
            let Some(i) = pending
                .iter()
                .position(|p| p.requires.iter().all(|d| ready.contains(d)))
            else {
                let stuck = pending.iter().map(|p| p.id).collect::<Vec<_>>().join(", ");
                return Err(format!("存在循环依赖，无法装配 {stuck}"));
            };
            let entry = pending.remove(i);
            ready.insert(entry.id);
            active.push(entry);
        }
        Ok((active, disabled))
    }

    pub fn build(&self, disabled: &str, provider: &str) -> Result<Kernel, String> {
        let (active, disabled) = self.resolve(disabled)?;
        let modules = Modules::from_active(active.iter().filter_map(|p| p.module));
        let mut assembly = Assembly::default();
        for plugin in &active {
            let owner = plugin.id;
            let mut registrar = Registrar {
                owner,
                modules,
                assembly: &mut assembly,
            };
            // Axum signals conflicting method/path registrations by panicking.
            // Never publish or reuse a partially installed registry.
            catch_unwind(AssertUnwindSafe(|| (plugin.install)(&mut registrar)))
                .map_err(|_| format!("插件 {owner} 注册失败，请检查路由冲突或初始化错误"))?
                .map_err(|msg| format!("插件 {owner} 注册失败，{msg}"))?;
        }
        let (search_provider, search) = assembly
            .providers
            .into_iter()
            .find(|(id, _)| *id == provider)
            .ok_or_else(|| format!("搜索服务 {provider:?} 未注册或已停用"))?;
        Ok(Kernel {
            routes: assembly.routes,
            extensions: Extensions {
                modules,
                article: assembly.article,
                events: assembly.events,
                search,
            },
            active,
            disabled,
            search_provider,
        })
    }
}
