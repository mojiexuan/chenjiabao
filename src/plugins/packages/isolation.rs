//! An activation owns a one-way fault latch, shared with every render plan
//! and dependent. The request path never waits for a database write.
use super::{Bundles, Info, Library, Loaded};
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool};
use std::{
    panic::{AssertUnwindSafe, catch_unwind},
    sync::{Arc, OnceLock},
};
use tokio::runtime::Handle;

type Latch = Arc<OnceLock<String>>;

#[derive(Clone, Default)]
pub(super) struct Guard {
    own: Latch,
    ancestors: Vec<(String, Latch)>,
}

impl Guard {
    pub(super) fn isolated(reason: String) -> Self {
        let guard = Self::default();
        let _ = guard.own.set(reason);
        guard
    }

    pub(super) fn inherit(&mut self, id: &str, parent: &Self) {
        for (id, latch) in std::iter::once((id, &parent.own))
            .chain(parent.ancestors.iter().map(|(name, g)| (name.as_str(), g)))
        {
            if !self.ancestors.iter().any(|(name, _)| name == id) {
                self.ancestors.push((id.into(), latch.clone()));
            }
        }
    }

    pub(super) fn renewed_graph(&self) -> Self {
        Self {
            own: self.own.clone(),
            ancestors: Vec::new(),
        }
    }

    pub(super) fn blocked(&self) -> bool {
        self.own.get().is_some() || self.ancestors.iter().any(|(_, l)| l.get().is_some())
    }

    pub(super) fn reason(&self) -> Option<String> {
        self.own.get().cloned().or_else(|| {
            self.ancestors
                .iter()
                .find(|(_, l)| l.get().is_some())
                .map(|(id, _)| format!("依赖 {id} 已隔离，修复依赖后自动恢复"))
        })
    }
}

pub(super) fn protect<T>(call: impl FnOnce() -> Result<T>) -> Result<T> {
    catch_unwind(AssertUnwindSafe(call)).unwrap_or_else(|_| Err(Error::bad_request("插件执行异常")))
}

fn isolate(latch: &Latch, info: &Info, db: &PgPool, runtime: &Handle, reason: String) {
    if latch.set(reason.clone()).is_err() {
        return;
    }
    tracing::error!(plugin=%info.id,%reason,"第三方插件已隔离");
    let id = info.id.clone();
    let fault = Fault {
        digest: info.digest.clone(),
        epoch: info.epoch,
        reason,
    };
    let pool = db.clone();
    runtime.spawn(async move {
        if let Err(err) = persist(&pool, &id, &fault).await {
            tracing::error!(plugin=%id,%err,"隔离已在本机生效，持久化失败");
        }
    });
}

impl Loaded {
    pub(super) fn invoke<T>(
        &self,
        db: &PgPool,
        stage: &'static str,
        call: impl FnOnce() -> Result<T>,
    ) -> Result<T> {
        if self.guard.blocked() {
            return Err(Error::not_found());
        }
        match protect(call) {
            Ok(output) if !self.guard.blocked() => Ok(output),
            Ok(_) => Err(Error::not_found()),
            Err(err) => {
                // Messages come exclusively from host validators, never the
                // guest's return bytes, the request body, or a panic payload.
                let reason = format!("{stage}失败，{}", err.message);
                isolate(&self.guard.own, &self.info, db, &Handle::current(), reason);
                if let Some(program) = &self.program {
                    program.shutdown();
                }
                Err(err)
            }
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Fault {
    digest: String,
    epoch: u64,
    reason: String,
}

async fn persist(pool: &PgPool, id: &str, fault: &Fault) -> Result<()> {
    let mut tx = pool.begin().await?;
    // Serialize with install/restart/removal. A delayed worker from an old
    // activation must never quarantine its replacement, even for identical ZIPs.
    sqlx::query("SELECT pg_advisory_xact_lock(682146715)")
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO site_settings(key,value)
        SELECT $1,$2 FROM site_settings WHERE key='pluginPackages'
        AND (value::json -> $3::text ->> 'digest')=$4
        AND coalesce(value::json -> $3::text ->> 'epoch','0')=$5
        ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .bind(format!("pluginFault.{id}"))
    .bind(serde_json::to_string(fault).map_err(|_| Error::internal())?)
    .bind(id)
    .bind(&fault.digest)
    .bind(fault.epoch.to_string())
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

pub(in crate::plugins) async fn clear_fault(db: &mut PgConnection, id: &str) -> Result<()> {
    sqlx::query("DELETE FROM site_settings WHERE key=$1")
        .bind(format!("pluginFault.{id}"))
        .execute(db)
        .await?;
    Ok(())
}

async fn faults(db: &mut PgConnection) -> Result<Vec<(String, Fault)>> {
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT key,value FROM site_settings WHERE key LIKE 'pluginFault.%'")
            .fetch_all(db)
            .await?;
    Ok(rows
        .into_iter()
        .filter_map(|(k, v)| {
            let id = k.strip_prefix("pluginFault.")?;
            serde_json::from_str(&v)
                .ok()
                .map(|fault| (id.to_owned(), fault))
        })
        .collect())
}

pub(in crate::plugins) async fn restore_faults(
    db: &mut PgConnection,
    bundles: &mut Bundles,
) -> Result<()> {
    if bundles.is_empty() {
        return Ok(());
    }
    for (id, fault) in faults(db).await? {
        if let Some(raw) = bundles.get_mut(&id)
            && raw.epoch == fault.epoch
            && raw.digest == fault.digest
        {
            raw.fault = Some(fault.reason);
        }
    }
    Ok(())
}

impl Library {
    pub(in crate::plugins) fn observe(&self, out: &mut Vec<crate::plugins::monitor::Status>) {
        for entry in self.entries.values() {
            let info = &entry.info;
            let retryable = !info.broken
                && entry.guard.own.get().is_some_and(|cause| {
                    [
                        "插件进程超时",
                        "插件进程异常退出或通信中断",
                        "插件进程启动超时",
                        "无法启动插件进程",
                        "无法启动插件监控线程",
                    ]
                    .iter()
                    .any(|message| cause.ends_with(message))
                });
            out.push(crate::plugins::monitor::Status::new(
                &info.id,
                &info.name,
                false,
                info.enabled,
                entry.program.as_ref().map(|p| p.meter()),
                entry.guard.reason().or_else(|| info.fault.clone()),
                retryable,
            ));
        }
    }

    // A worker may exit while every page is served from cache. Share the
    // activation latch, never a Program or a snapshot, with its supervisor.
    pub(in crate::plugins) fn watch_workers(&self, db: &PgPool) {
        for entry in self.entries.values() {
            if let Some(program) = &entry.program {
                let latch = entry.guard.own.clone();
                let info = entry.info.clone();
                let db = db.clone();
                let runtime = Handle::current();
                program.on_failure(move |reason| {
                    isolate(&latch, &info, &db, &runtime, reason.into());
                });
            }
        }
    }

    pub(in crate::plugins) async fn sync_faults(&self, db: &mut PgConnection) -> Result<()> {
        if self.entries.is_empty() {
            return Ok(());
        }
        for (id, fault) in faults(db).await? {
            if let Some(Loaded {
                info: Info { epoch, digest, .. },
                guard,
                program,
            }) = self.entries.get(&id)
                && *epoch == fault.epoch
                && *digest == fault.digest
            {
                let _ = guard.own.set(fault.reason);
                if let Some(program) = program {
                    program.shutdown();
                }
            }
        }
        Ok(())
    }
}
