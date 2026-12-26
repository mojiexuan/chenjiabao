//! Registration describes routes. This separate lifetime owns resources that
//! must survive an unrelated registry rebuild and drain with in-flight work.
use super::{Plugin, StartupFailure};
use std::{
    collections::{BTreeMap, HashSet},
    panic::{AssertUnwindSafe, catch_unwind},
    sync::Arc,
};

pub type Stop = Box<dyn FnOnce() + Send + Sync>;
pub type Start = fn(&'static str, Option<&str>) -> Result<Stop, String>;

struct Instance {
    id: &'static str,
    stop: Option<Stop>,
}

impl Drop for Instance {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take()
            && catch_unwind(AssertUnwindSafe(stop)).is_err()
        {
            tracing::error!(plugin = self.id, "插件释放资源时发生异常");
        }
    }
}

#[derive(Default)]
pub(crate) struct Lifecycle(Vec<Arc<Instance>>);

impl Lifecycle {
    /// Input is already topologically sorted. Restart dependents when one of
    /// their dependencies changes. Unaffected instances retain their resources.
    pub fn prepare(
        active: &[Plugin],
        values: &BTreeMap<String, String>,
        previous: Option<&Self>,
        changed: HashSet<&str>,
    ) -> Result<Self, String> {
        Self::stage(active, values, previous, changed).map_err(|failure| failure.reason)
    }

    pub(super) fn stage(
        active: &[Plugin],
        values: &BTreeMap<String, String>,
        previous: Option<&Self>,
        mut changed: HashSet<&str>,
    ) -> Result<Self, StartupFailure> {
        let mut next = Self::default();
        for plugin in active {
            let id = plugin.id;
            if !changed.contains(id)
                && !plugin.requires.iter().any(|dep| changed.contains(dep))
                && let Some(old) = previous.and_then(|p| p.0.iter().find(|i| i.id == id))
            {
                next.0.push(old.clone());
                continue;
            }
            changed.insert(id);
            let stop = plugin
                .start
                .map(|start| {
                    catch_unwind(AssertUnwindSafe(|| {
                        start(id, values.get(id).map(String::as_str))
                    }))
                    .map_err(|_| format!("插件 {id} 启动时发生异常"))?
                    .map_err(|reason| format!("插件 {id} 启动失败，{reason}"))
                })
                .transpose()
                .map_err(|reason| StartupFailure::callback(plugin, reason))?;
            next.0.push(Arc::new(Instance { id, stop }));
        }
        Ok(next)
    }
}

impl Drop for Lifecycle {
    fn drop(&mut self) {
        // Also runs when preparing a later plugin fails or a DB commit aborts.
        while self.0.pop().is_some() {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn starts_dependencies_first_rolls_back_and_drains_in_reverse_order() {
        static EVENTS: Mutex<Vec<String>> = Mutex::new(Vec::new());
        fn hook(id: &'static str, value: Option<&str>) -> Result<Stop, String> {
            EVENTS.lock().unwrap().push(format!("+{id}"));
            if value == Some("fail") {
                return Err("bad config".to_owned());
            }
            Ok(Box::new(move || {
                EVENTS.lock().unwrap().push(format!("-{id}"))
            }))
        }
        let plugins = [
            Plugin::native("db", &[], |_| Ok(())).lifecycle(hook),
            Plugin::native("view", &["db"], |_| Ok(())).lifecycle(hook),
            Plugin::native("other", &[], |_| Ok(())).lifecycle(hook),
        ];
        let empty = BTreeMap::new();
        let first = Lifecycle::prepare(&plugins, &empty, None, HashSet::new()).unwrap();
        let failed = Lifecycle::prepare(
            &plugins,
            &BTreeMap::from([("view".into(), "fail".into())]),
            Some(&first),
            HashSet::from(["db"]),
        );
        assert!(failed.is_err());
        let next =
            Lifecycle::prepare(&plugins, &empty, Some(&first), HashSet::from(["db"])).unwrap();
        assert_eq!(
            *EVENTS.lock().unwrap(),
            [
                "+db", "+view", "+other", "+db", "+view", "-db", "+db", "+view"
            ]
        );
        drop(first);
        drop(next);
        assert_eq!(
            &EVENTS.lock().unwrap()[8..],
            ["-view", "-db", "-other", "-view", "-db"]
        );
    }
}
