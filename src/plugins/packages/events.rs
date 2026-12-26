//! A native write and its fan-out commit together, even in a business worker.
//! Only the serving process invokes Wasm. IPC and local wake-ups carry no jobs.
use super::{Info, Library, api};
use crate::{AppState, Error, Result, kernel::Event, plugins::manager::Manager};
use chrono::{FixedOffset, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{Acquire, Postgres, Transaction, types::Json};
use std::{sync::Weak, time::Duration};

#[derive(Serialize, Deserialize, Clone, Copy)]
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

impl Event<'_> {
    fn notification(self) -> Option<Notification> {
        match self {
            Event::AdminChanged {
                resource: "posts",
                id,
            } => Some(Notification::Posts { id }),
            Event::AdminChanged { .. } => None,
            Event::CommentCreated {
                post_id,
                id,
                approved,
            } => Some(Notification::Comments {
                post_id,
                id,
                approved,
            }),
            Event::LinkSubmitted => Some(Notification::Links),
        }
    }

    pub(crate) async fn commit(self, mut tx: Transaction<'_, Postgres>) -> Result<()> {
        if let Some(event) = self.notification() {
            // Lock only matching subscriptions, not the registry. Concurrent
            // revocations cannot break the FK or retarget a queued delivery.
            sqlx::query(
                "INSERT INTO plugin_event_outbox(plugin_id,epoch,payload)
                 SELECT plugin_id,epoch,$1 FROM plugin_event_subscriptions
                 WHERE $2 = ANY(grants) FOR KEY SHARE",
            )
            .bind(Json(event))
            .bind(event.permission())
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }
}

pub(in crate::plugins) fn dispatch(manager: Weak<Manager>) {
    tokio::spawn(async move {
        while let Some(state) = manager.upgrade().map(|m| m.current_state()) {
            let shared = state.shared.clone();
            match deliver(state).await {
                Ok(true) => continue,
                Ok(false) => {
                    tokio::select! {
                        _ = shared.wasm_events.notified() => {},
                        _ = tokio::time::sleep(Duration::from_secs(1)) => {},
                    }
                }
                Err(error) => {
                    tracing::warn!(%error, "插件事件处理失败，将重试");
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
            }
        }
    });
}

#[derive(sqlx::FromRow)]
struct Job {
    id: i64,
    plugin_id: String,
    epoch: String,
    payload: serde_json::Value,
    attempts: i32,
}

async fn deliver(state: AppState) -> Result<bool> {
    // Replicas can lag the registry or be locally quarantined. Only a healthy
    // matching activation may claim work, even immediately after a restart.
    let (ids, epochs): (Vec<_>, Vec<_>) = state
        .packages
        .entries
        .values()
        .filter(|p| p.program.is_some() && !p.guard.blocked() && subscribed(&p.info))
        .map(|p| (p.info.id.as_str(), p.info.epoch.to_string()))
        .unzip();
    if ids.is_empty() {
        return Ok(false);
    }
    let mut tx = state.db.begin().await?;
    // Lock the head job and its subscription across the bounded, pure Wasm
    // call. Independent subscriptions can run in parallel across replicas.
    // NO KEY UPDATE permits new enqueues but excludes grant changes.
    let job = sqlx::query_as::<_, Job>(
        "SELECT j.id,j.plugin_id,j.epoch,j.payload,j.attempts
         FROM plugin_event_subscriptions s
         JOIN plugin_event_outbox j ON j.id = (
             SELECT id FROM plugin_event_outbox
             WHERE plugin_id=s.plugin_id AND available_at IS NOT NULL
             ORDER BY id LIMIT 1
         )
         WHERE (s.plugin_id,s.epoch) IN (SELECT * FROM unnest($1::text[],$2::text[]))
           AND j.available_at <= now()
         ORDER BY j.id LIMIT 1 FOR NO KEY UPDATE OF s,j SKIP LOCKED",
    )
    .bind(ids)
    .bind(epochs)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(job) = job else {
        tx.rollback().await?;
        return Ok(false);
    };
    let Ok(permit) = state.wasm_cpu.clone().try_acquire_owned() else {
        tx.rollback().await?;
        return Ok(false);
    };
    let id = job.id;
    let attempts = job.attempts + 1;
    // A savepoint lets us persist backoff even if PostgreSQL rejects a
    // receipt. A connection loss rolls back both the receipt and the ack.
    let mut savepoint = tx.begin().await?;
    let result = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        job.invoke(&state)
    })
    .await
    .map_err(|_| Error::internal())?;
    let saved = match result {
        Ok((plugin, epoch, receipt)) => sqlx::query(
            "UPDATE site_settings SET value=jsonb_set(value::jsonb,'{entries}',
             (jsonb_build_array($1::jsonb) || (value::jsonb->'entries')) - 10)::text
             WHERE key=$2 AND value::jsonb->>'epoch'=$3
               AND jsonb_typeof(value::jsonb->'entries')='array'",
        )
        .bind(Json(receipt))
        .bind(key(&plugin))
        .bind(epoch)
        .execute(&mut *savepoint)
        .await
        .is_ok_and(|r| r.rows_affected() == 1),
        Err(_) => false,
    };
    if saved {
        savepoint.commit().await?;
        sqlx::query("DELETE FROM plugin_event_outbox WHERE id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    } else {
        savepoint.rollback().await?;
        tracing::warn!(id, attempts, "插件事件未确认，连续失败 8 次后暂停");
        sqlx::query(
            "UPDATE plugin_event_outbox SET attempts=$2,
             available_at=CASE WHEN $2 < 8 THEN now() + (1 << ($2 - 1)) * interval '1 second' END
             WHERE id=$1",
        )
        .bind(id)
        .bind(attempts)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(true)
}

impl Job {
    fn invoke(self, state: &AppState) -> Result<(String, String, Receipt)> {
        let event: Notification =
            serde_json::from_value(self.payload).map_err(|_| Error::internal())?;
        let entry = state
            .packages
            .entries
            .get(&self.plugin_id)
            .filter(|p| {
                p.info.epoch.to_string() == self.epoch
                    && p.info.allows(event.permission())
                    && !p.guard.blocked()
            })
            .ok_or_else(Error::internal)?;
        let program = entry.program.as_ref().ok_or_else(Error::internal)?;
        // Guest faults already quarantine the activation. Record the failure
        // instead of repeatedly executing a known-bad program.
        let result = entry.invoke(&state.db, "事件处理", || {
            api::notify(&entry.info, program, &event)
        });
        // The worker can fail, or its guard can close between dispatch and
        // invocation (including a dependency fault). Neither acknowledges work.
        if let Err(err) = &result
            && matches!(
                err.status,
                axum::http::StatusCode::SERVICE_UNAVAILABLE | axum::http::StatusCode::NOT_FOUND
            )
        {
            return Err(Error::internal());
        }
        let receipt = Receipt {
            topic: event.topic().into(),
            at: Utc::now()
                .with_timezone(&FixedOffset::east_opt(8 * 3600).unwrap())
                .format("%Y-%m-%d %H:%M:%S")
                .to_string(),
            ok: result.is_ok(),
            text: result.unwrap_or_default(),
        };
        Ok((self.plugin_id, self.epoch, receipt))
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
    automatic: bool,
) -> Result<()> {
    // An automatic restart changes only the worker incarnation. Move the
    // existing queue (via the FK) and ledger together, without redelivery.
    if automatic && let Some(entry) = next.entries.get(id).filter(|p| subscribed(&p.info)) {
        let epoch = entry.info.epoch.to_string();
        let moved =
            sqlx::query("UPDATE plugin_event_subscriptions SET epoch=$2 WHERE plugin_id=$1")
                .bind(id)
                .bind(&epoch)
                .execute(&mut *db)
                .await?;
        if moved.rows_affected() == 1 {
            let ledger=sqlx::query("UPDATE site_settings SET value=jsonb_set(value::jsonb,'{epoch}',$2::text::jsonb)::text WHERE key=$1")
                .bind(key(id)).bind(epoch).execute(db).await?;
            if ledger.rows_affected() != 1 {
                return Err(Error::internal());
            }
            return Ok(());
        }
    }
    sqlx::query("DELETE FROM plugin_event_subscriptions WHERE plugin_id=$1")
        .bind(id)
        .execute(&mut *db)
        .await?;
    if let Some(entry) = next.entries.get(id).filter(|p| subscribed(&p.info)) {
        sqlx::query(
            "INSERT INTO plugin_event_subscriptions(plugin_id,epoch,grants) VALUES ($1,$2,$3)",
        )
        .bind(id)
        .bind(entry.info.epoch.to_string())
        .bind(
            api::EVENTS
                .into_iter()
                .filter(|k| entry.info.allows(k))
                .collect::<Vec<_>>(),
        )
        .execute(&mut *db)
        .await?;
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
