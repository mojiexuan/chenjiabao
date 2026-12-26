//! Restoring a deployed registry is fault tolerant. Explicit admin changes
//! are still transactional and must never publish a newly broken graph.
use super::*;
use serde_json::Value;

pub(in crate::plugins) fn decode_bundles(data: &str) -> Result<(Bundles, bool)> {
    let mut values: BTreeMap<String, Value> =
        serde_json::from_str(data).map_err(|_| Error::internal())?;
    let total = values.len();
    values.retain(|id, _| valid_id(id));
    let read_only = values.len() != total;
    if values.len() > MAX_PACKAGES {
        return Err(Error::bad_request("插件存储目录无效"));
    }
    Ok((
        values
            .into_iter()
            .map(|(id, value)| {
                let raw = Stored::deserialize(&value).unwrap_or_else(|_| Stored {
                    malformed: Some(value),
                    ..Default::default()
                });
                (id, raw)
            })
            .collect(),
        read_only,
    ))
}

// Preserve an unreadable package verbatim as a JSON value when editing a
// healthy sibling. Only explicit uninstall may discard that package.
pub(in crate::plugins) fn encode_bundles(packages: &Bundles) -> Result<String> {
    if packages.values().all(|raw| raw.malformed.is_none()) {
        return serde_json::to_string(packages).map_err(|_| Error::internal());
    }
    let mut map = BTreeMap::new();
    for (id, p) in packages {
        let value = match &p.malformed {
            Some(value) => value.clone(),
            None => serde_json::to_value(p).map_err(|_| Error::internal())?,
        };
        map.insert(id, value);
    }
    serde_json::to_string(&map).map_err(|_| Error::internal())
}

impl Loaded {
    fn broken(id: &str, reason: String) -> Self {
        tracing::error!(plugin=%id,%reason,"启动时隔离异常插件");
        Self {
            info: Info {
                id: id.into(),
                name: "无法加载的插件".into(),
                version: "0.0.0".into(),
                broken: true,
                fault: Some(reason.clone()),
                ..Default::default()
            },
            guard: isolation::Guard::isolated(reason),
            program: None,
        }
    }

    fn prepare(
        id: &str,
        raw: &Stored,
        revision: u64,
        old: Option<&Loaded>,
        changed: Option<&HashSet<&str>>,
        restore: bool,
    ) -> Result<Self> {
        let bytes = raw.bytes()?;
        if let Some(old) = old
            && !old.info.broken
            && old.info.fault.is_none()
            && old.info.digest == raw.digest
            && old.info.enabled == raw.enabled
            && old.info.grants == raw.grants
            && old.info.epoch == raw.epoch
            && !changed.is_some_and(|set| set.contains(id))
        {
            if let Some(fault) = &raw.fault {
                return Ok(Self {
                    info: old.info.clone(),
                    guard: isolation::Guard::isolated(fault.clone()),
                    program: None,
                });
            }
            return Ok(Self {
                info: old.info.clone(),
                program: old.program.clone(),
                guard: old.guard.renewed_graph(),
            });
        }
        let (mut info, wasm) = parse(&bytes)?;
        if info.id != id {
            return Err(Error::bad_request("插件标识不一致"));
        }
        if (info.api == 2 && raw.epoch == 0) || raw.epoch > revision {
            return Err(Error::bad_request("插件授权版本无效"));
        }
        info.epoch = raw.epoch;
        info.enabled = raw.enabled;
        info.rollback = raw.previous.as_ref().map(|old| old.version.clone());
        info.authorize(raw.grants.clone())?;
        let guard = raw
            .fault
            .clone()
            .map(isolation::Guard::isolated)
            .unwrap_or_default();
        let candidate = if guard.blocked() {
            Ok(None)
        } else if changed.is_none() {
            // CLI validates the ABI but never calls guest code.
            Program::compile(&wasm).map(|_| None)
        } else if raw.enabled {
            compile(&info, &wasm).map(Some)
        } else if old.is_some_and(|old| old.info.digest != raw.digest) {
            compile(&info, &wasm).map(|_| None)
        } else {
            Ok(None)
        };
        // Unavailable process resources do not mean the ZIP is corrupt.
        // Keep the metadata so the administrator can retry without reinstalling.
        let program = match candidate {
            Ok(program) => program,
            Err(error)
                if restore && error.status == axum::http::StatusCode::SERVICE_UNAVAILABLE =>
            {
                tracing::error!(plugin=%id,%error,"启动时隔离不可用的插件进程");
                return Ok(Self {
                    info,
                    guard: isolation::Guard::isolated(error.message),
                    program: None,
                });
            }
            Err(error) => return Err(error),
        };
        Ok(Self {
            info,
            program,
            guard,
        })
    }
}

fn reaches(
    id: &str,
    start: &str,
    entries: &BTreeMap<String, Loaded>,
    seen: &mut BTreeSet<String>,
) -> bool {
    if id == start {
        return true;
    }
    let Some(p) = entries.get(id) else {
        return false;
    };
    seen.insert(id.into())
        && p.info
            .requires
            .iter()
            .any(|d| reaches(d, start, entries, seen))
}

// Quarantine only the actual cycle/missing-edge owners. Downstream plugins
// inherit their latches and can resume when the dependency is repaired.
fn isolate_graph(entries: &mut BTreeMap<String, Loaded>) {
    let mut errors = Vec::new();
    // A manually damaged registry must not prevent the host from booting.
    let conflicts = entries
        .values()
        .filter(|p| p.info.enabled && p.info.allows(api::SHARE))
        .count()
        > 1;
    for (id, p) in entries.iter() {
        if conflicts && p.info.enabled && p.info.allows(api::SHARE) {
            errors.push((id.clone(), "文章分享区授权冲突".into()));
            continue;
        }
        for dep in &p.info.requires {
            if reaches(dep, id, entries, &mut BTreeSet::new()) {
                errors.push((id.clone(), "第三方插件存在循环依赖".into()));
                break;
            }
            if !entries.contains_key(dep) && !PLUGINS.iter().any(|n| n.id == dep) {
                errors.push((id.clone(), format!("依赖 {dep} 不存在")));
                break;
            }
        }
    }
    for (id, reason) in errors {
        entries.insert(id.clone(), Loaded::broken(&id, reason));
    }
}

// Environment switches can temporarily hide an otherwise valid dependency.
// Keep the original metadata and activation so restoring the dependency is
// sufficient. A new administrative change still cannot break a healthy edge.
fn suspend_unavailable(
    native: &BTreeSet<&'static str>,
    entries: &mut BTreeMap<String, Loaded>,
    previous: Option<&Library>,
    restore: bool,
) {
    let disabled: BTreeSet<_> = entries
        .values()
        .filter(|p| !p.info.enabled && !p.info.broken)
        .map(|p| p.info.id.clone())
        .collect();
    for (id, p) in entries.iter_mut() {
        if !p.info.enabled {
            continue;
        }
        let was_suspended = previous
            .and_then(|lib| lib.entries.get(id))
            .is_some_and(|old| old.info.fault.is_some() && old.info.digest == p.info.digest);
        if !restore && !was_suspended {
            continue;
        }
        if let Some(dep) = p.info.requires.iter().find(|d| {
            disabled.contains(*d) || (!d.starts_with("ext.") && !native.contains(d.as_str()))
        }) {
            let reason = format!("依赖 {dep} 未启用，恢复依赖后自动恢复");
            p.info.fault = Some(reason.clone());
            p.guard = isolation::Guard::isolated(reason);
        }
    }
}

impl Library {
    pub(in crate::plugins) fn build(
        revision: u64,
        active: &[Plugin],
        stored: &Bundles,
        previous: Option<&Self>,
        changed: Option<&HashSet<&str>>,
    ) -> Result<Self> {
        Self::assemble(revision, active, stored, previous, changed, false)
    }

    pub(in crate::plugins) fn restore(
        revision: u64,
        active: &[Plugin],
        stored: &Bundles,
        previous: Option<&Self>,
        changed: Option<&HashSet<&str>>,
    ) -> Result<Self> {
        Self::assemble(revision, active, stored, previous, changed, true)
    }

    fn assemble(
        revision: u64,
        active: &[Plugin],
        stored: &Bundles,
        previous: Option<&Self>,
        changed: Option<&HashSet<&str>>,
        restore: bool,
    ) -> Result<Self> {
        if stored.len() > MAX_PACKAGES {
            return Err(Error::bad_request("最多安装 12 个第三方插件"));
        }
        let native = active.iter().map(|p| p.id).collect();
        let mut entries = BTreeMap::new();
        for (id, raw) in stored {
            let old = previous.and_then(|p| p.entries.get(id));
            let loaded = if !restore && let Some(old) = old.filter(|p| p.info.broken) {
                old.clone()
            } else {
                match isolation::protect(|| {
                    Loaded::prepare(id, raw, revision, old, changed, restore)
                }) {
                    Ok(entry) => entry,
                    Err(error) if restore => Loaded::broken(id, error.message),
                    Err(error) => return Err(error),
                }
            };
            entries.insert(id.clone(), loaded);
        }
        if restore {
            isolate_graph(&mut entries);
        }
        suspend_unavailable(&native, &mut entries, previous, restore);
        let order: Vec<String> = resolve(&native, entries.values().map(|p| &p.info))?
            .into_iter()
            .map(String::from)
            .collect();
        for id in &order {
            let p = &entries[id];
            if !p.info.enabled {
                continue;
            }
            let mut guard = p.guard.renewed_graph();
            for dep in &p.info.requires {
                if let Some(parent) = entries.get(dep) {
                    guard.inherit(dep, &parent.guard);
                }
            }
            entries.get_mut(id).expect("resolved entry").guard = guard;
        }
        let enabled = order
            .iter()
            .map(|id| &entries[id])
            .filter(|p| p.program.is_some() && !p.guard.blocked());
        let home = Plan::new(enabled.clone().filter(|p| p.info.slot == SLOTS[0]));
        let articles = Plan::new(enabled.filter(|p| {
            SLOTS[1..].contains(&p.info.slot.as_str())
                && (p.info.slot != "article.share" || p.info.allows(api::SHARE))
        }));
        Ok(Self {
            revision,
            native,
            entries,
            home,
            articles,
            storage_error: false,
        })
    }
}
