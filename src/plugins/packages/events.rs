//! Best-effort notifications for committed writes. A job retains neither a
//! request nor its outgoing generation. Only current subscriptions can run.
use super::{Info, Library, Loaded, api};
use crate::{AppState, Error, Result, kernel::Event, plugins::manager::Manager};
use chrono::{FixedOffset, Utc};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, OnceLock, Weak};
use tokio::sync::mpsc;

#[derive(Serialize, Clone, Copy)]
#[serde(tag = "topic")]
pub(super) enum Notification {
    #[serde(rename = "posts.changed")]
    Posts {
        #[serde(skip_serializing_if = "Option::is_none")]
        id: Option<i32>,
    },
    #[serde(rename = "comments.created")]
    Comments {
        id: i32,
        #[serde(rename = "postId")]
        post_id: i32,
        approved: bool,
    },
    #[serde(rename = "links.submitted")]
    Links,
}

impl Notification {
    pub(super) fn samples() -> [Self; 3] {
        [
            Self::Posts { id: Some(1) },
            Self::Comments {
                id: 1,
                post_id: 1,
                approved: false,
            },
            Self::Links,
        ]
    }
    fn index(self) -> usize {
        match self {
            Self::Posts { .. } => 0,
            Self::Comments { .. } => 1,
            Self::Links => 2,
        }
    }
    pub(super) fn permission(self) -> &'static str {
        api::EVENTS[self.index()]
    }
    fn topic(self) -> &'static str {
        ["posts.changed", "comments.created", "links.submitted"][self.index()]
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Receipt {
    pub topic: String,
    pub at: String,
    pub text: String,
    pub ok: bool,
}

type Targets = Arc<[(String, u64)]>;

#[derive(Default)]
pub(super) struct Listeners([Targets; 3]);

impl Listeners {
    pub(super) fn new<'a>(plugins: impl Iterator<Item = &'a Loaded>) -> Self {
        let mut targets: [Vec<_>; 3] = Default::default();
        for guest in plugins {
            for (group, key) in targets.iter_mut().zip(api::EVENTS) {
                if guest.info.allows(key) {
                    group.push((guest.info.id.clone(), guest.info.epoch));
                }
            }
        }
        Self(targets.map(Arc::from))
    }
}

struct Job {
    manager: Weak<Manager>,
    event: Notification,
    targets: Targets,
}

#[derive(Default)]
pub(crate) struct Dispatcher(OnceLock<mpsc::Sender<Job>>);

impl Library {
    pub(crate) fn emit(&self, state: &AppState, event: Event<'_>) {
        let event = match event {
            Event::AdminChanged {
                resource: "posts",
                id,
            } => Notification::Posts { id },
            Event::AdminChanged { .. } => return,
            Event::CommentCreated {
                post_id,
                id,
                approved,
            } => Notification::Comments {
                post_id,
                id,
                approved,
            },
            Event::LinkSubmitted => Notification::Links,
        };
        let targets = &self.listeners.0[event.index()];
        if targets.is_empty() {
            return;
        }
        let queue = state.wasm_events.0.get_or_init(|| {
            let (tx, mut rx) = mpsc::channel::<Job>(128);
            tokio::spawn(async move {
                while let Some(job) = rx.recv().await {
                    if let Err(err) = job.run().await {
                        tracing::warn!(%err,"插件事件处理失败");
                    }
                }
            });
            tx
        });
        if queue
            .try_send(Job {
                manager: state.manager.clone(),
                event,
                targets: targets.clone(),
            })
            .is_err()
        {
            tracing::warn!(topic = event.topic(), "插件事件队列已满，已跳过通知");
        }
    }
}

impl Job {
    async fn run(self) -> Result<()> {
        let Some(manager) = self.manager.upgrade() else {
            return Ok(());
        };
        let shared = manager.current_state().shared.clone();
        let permit = shared
            .wasm_cpu
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| Error::internal())?;
        let receipts = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            let mut receipts = Vec::new();
            for (id, epoch) in self.targets.iter() {
                let current = manager.current_state();
                let Some(entry) = current.packages.entries.get(id) else {
                    continue;
                };
                let Some(program) = entry.program.as_ref() else {
                    continue;
                };
                if entry.guard.blocked()
                    || entry.info.epoch != *epoch
                    || !entry.info.allows(self.event.permission())
                {
                    continue;
                }
                let result = entry
                    .invoke(&current.db, "事件处理", || {
                        api::notify(&entry.info, program, &self.event)
                    })
                    .ok();
                let receipt = Receipt {
                    topic: self.event.topic().into(),
                    at: Utc::now()
                        .with_timezone(&FixedOffset::east_opt(8 * 3600).unwrap())
                        .format("%Y-%m-%d %H:%M:%S")
                        .to_string(),
                    ok: result.is_some(),
                    text: result.unwrap_or_default(),
                };
                receipts.push((key(id), epoch.to_string(), receipt));
            }
            receipts
        })
        .await
        .map_err(|_| Error::internal())?;
        for (key, epoch, receipt) in receipts {
            // Atomic append across replicas. A worker can neither recreate a
            // deleted row nor overwrite a newer installation's receipts.
            let result = sqlx::query(
                "UPDATE site_settings SET value=jsonb_set(value::jsonb,'{entries}',
                 (jsonb_build_array($1::jsonb) || (value::jsonb->'entries')) - 10)::text
                 WHERE key=$2 AND value::jsonb->>'epoch'=$3",
            )
            .bind(sqlx::types::Json(receipt))
            .bind(&key)
            .bind(epoch)
            .execute(&shared.db)
            .await;
            if let Err(err) = result {
                tracing::warn!(%err,%key,"未能保存插件事件记录");
            }
        }
        Ok(())
    }
}

fn subscribed(info: &Info) -> bool {
    info.enabled && api::EVENTS.iter().any(|k| info.allows(k))
}

fn key(id: &str) -> String {
    format!("pluginEvents.{id}")
}

#[derive(Serialize, Deserialize)]
struct Ledger {
    epoch: u64,
    entries: Vec<Receipt>,
}

pub(in crate::plugins) async fn reset_receipts(
    db: &mut sqlx::PgConnection,
    id: &str,
    next: &Library,
) -> Result<()> {
    if let Some(entry) = next.entries.get(id).filter(|p| subscribed(&p.info)) {
        let ledger = Ledger {
            epoch: entry.info.epoch,
            entries: Vec::new(),
        };
        sqlx::query(
            "INSERT INTO site_settings(key,value) VALUES ($1,$2)
            ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .bind(key(id))
        .bind(serde_json::to_string(&ledger).map_err(|_| Error::internal())?)
        .execute(db)
        .await?;
    } else {
        sqlx::query("DELETE FROM site_settings WHERE key=$1")
            .bind(key(id))
            .execute(db)
            .await?;
    }
    Ok(())
}

pub(super) async fn populate(state: &AppState, entries: &mut [Info]) -> Result<()> {
    let keys: Vec<_> = entries
        .iter()
        .filter(|p| subscribed(p))
        .map(|p| key(&p.id))
        .collect();
    if keys.is_empty() {
        return Ok(());
    }
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT key,value FROM site_settings WHERE key=ANY($1)")
            .bind(keys)
            .fetch_all(&state.db)
            .await?;
    for (key, value) in rows {
        let Some(id) = key.strip_prefix("pluginEvents.") else {
            continue;
        };
        if let Some(info) = entries.iter_mut().find(|p| p.id == id)
            && let Ok(ledger) = serde_json::from_str::<Ledger>(&value)
            && ledger.epoch == info.epoch
        {
            info.events = ledger.entries;
        }
    }
    Ok(())
}
