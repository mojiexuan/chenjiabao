//! An extension can only replace its own small map, only from a scheduled
//! callback. No SQL, table names, object IDs or credentials cross the ABI.
use super::{Info, Library, Loaded, api, components, present};
use crate::{AppState, Error, Result, plugins::manager::Manager};
use serde::Deserialize;
use sqlx::{PgConnection, PgPool};
use std::{collections::BTreeMap, sync::Weak, time::Duration};

pub(super) type Store = BTreeMap<String, String>;

fn valid_key(key: &str) -> bool {
    key.len() <= 32
        && key.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
        && key
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

pub(super) fn validate(
    permissions: &[String],
    slot: &str,
    routes: Option<&[String]>,
    interval: Option<u32>,
) -> Result<()> {
    let asks = |key: &str| permissions.iter().any(|p| p == key);
    if asks(api::ROUTES) != routes.is_some()
        || routes.is_some_and(|list| {
            !(1..=4).contains(&list.len())
                || list
                    .iter()
                    .enumerate()
                    .any(|(i, key)| !valid_key(key) || list[..i].contains(key))
        })
    {
        return Err(Error::bad_request(
            "routes.public 需要 1 至 4 个不同的路由名称，限 32 个小写字母、数字或短横线，以字母开头",
        ));
    }
    if asks(api::TASKS) != interval.is_some()
        || interval.is_some_and(|seconds| !(60..=86400).contains(&seconds))
    {
        return Err(Error::bad_request(
            "tasks.interval 需要设置 intervalSeconds，范围 60 至 86400 秒",
        ));
    }
    if asks(api::SHARE) != (slot == "article.share") {
        return Err(Error::bad_request(
            "article.share 与 override.share 必须同时声明",
        ));
    }
    Ok(())
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Update {
    #[serde(default)]
    text: String,
    #[serde(default, deserialize_with = "present")]
    storage: Option<Store>,
}

fn check_store(store: &Store) -> Result<String> {
    let data = serde_json::to_string(store).map_err(|_| Error::internal())?;
    if data.len() > 1024
        || store.len() > 16
        || store
            .iter()
            .any(|(k, v)| !valid_key(k) || v.chars().any(char::is_control))
    {
        return Err(Error::bad_request(
            "插件存储需为至多 16 项、1024 字节的有效字符串映射",
        ));
    }
    Ok(data)
}

pub(super) fn update(raw: &str, writable: bool) -> Result<Update> {
    if raw.is_empty() {
        return Ok(Update::default());
    }
    if !raw.trim_start().starts_with('{') {
        return Err(Error::bad_request("定时任务需返回 JSON 对象"));
    }
    let result: Update = serde_json::from_str(raw)
        .map_err(|_| Error::bad_request("定时任务仅支持 text 或 storage 字段"))?;
    if result.text.len() > 512 {
        return Err(Error::bad_request("定时任务备注超过 512 字节"));
    }
    if !result.text.is_empty() {
        components::check_text(&result.text, 512)?;
    }
    if let Some(store) = &result.storage {
        if !writable {
            return Err(Error::bad_request("插件未获 storage.private 授权"));
        }
        check_store(store)?;
    }
    Ok(result)
}

// Runs in the same transaction as registry changes. Revocation stops old
// snapshots reading or writing, even if the replacement has the same ZIP.
pub(in crate::plugins) async fn reconfigure(
    db: &mut PgConnection,
    id: &str,
    next: &Library,
    automatic: bool,
) -> Result<()> {
    let Some(entry) = next.entries.get(id) else {
        sqlx::query("DELETE FROM plugin_runtime WHERE plugin_id=$1")
            .bind(id)
            .execute(db)
            .await?;
        return Ok(());
    };
    let info = &entry.info;
    sqlx::query(
        "INSERT INTO plugin_runtime(plugin_id,epoch,next_run)
         VALUES ($1,$2,CASE WHEN $3 THEN now() END)
         ON CONFLICT(plugin_id) DO UPDATE SET epoch=excluded.epoch,
         next_run=CASE WHEN $4 THEN plugin_runtime.next_run ELSE excluded.next_run END, last_run=CASE WHEN $4 THEN plugin_runtime.last_run END, note=CASE WHEN $4 THEN plugin_runtime.note ELSE '' END",
    )
    .bind(id)
    .bind(info.epoch.to_string())
    .bind(info.enabled && info.allows(api::TASKS))
    .bind(automatic)
    .execute(db)
    .await?;
    Ok(())
}

pub(super) async fn read_stores(
    db: &PgPool,
    wanted: &BTreeMap<String, u64>,
    budget: Duration,
) -> BTreeMap<String, Store> {
    if wanted.is_empty() {
        return BTreeMap::new();
    }
    let ids = wanted.keys().collect::<Vec<_>>();
    let rows = sqlx::query_as::<_, (String, String, String)>(
        "SELECT plugin_id,epoch,data FROM plugin_runtime WHERE plugin_id=ANY($1)",
    )
    .bind(ids)
    .fetch_all(db);
    let Ok(Ok(rows)) = tokio::time::timeout(budget, rows).await else {
        tracing::warn!("插件存储暂不可用");
        return BTreeMap::new();
    };
    rows.into_iter()
        .filter_map(|(id, epoch, raw)| {
            if *wanted.get(&id)? != epoch.parse::<u64>().ok()? {
                return None;
            }
            let store = serde_json::from_str(&raw).ok()?;
            check_store(&store).ok()?;
            Some((id, store))
        })
        .collect()
}

pub(super) async fn populate(state: &AppState, entries: &mut [Info]) -> Result<()> {
    if !entries.iter().any(|p| p.allows(api::TASKS)) {
        return Ok(());
    }
    let rows: Vec<(String,String,String,String)> = sqlx::query_as(
        "SELECT plugin_id,epoch,to_char(last_run AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS'),note
         FROM plugin_runtime WHERE last_run IS NOT NULL",
    ).fetch_all(&state.db).await?;
    for (id, epoch, time, note) in rows {
        if let Some(entry) = entries
            .iter_mut()
            .find(|p| p.id == id && p.epoch.to_string() == epoch && p.allows(api::TASKS))
        {
            entry.last_task = Some((time, note));
        }
    }
    Ok(())
}

pub(in crate::plugins) fn start_tasks(manager: Weak<Manager>) {
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(3)).await;
            let Some(manager) = manager.upgrade() else {
                break;
            };
            let state = manager.current_state();
            if let Err(error) = dispatch(&state).await {
                tracing::warn!(%error, "未能检查插件定时任务");
            }
        }
    });
}

fn scheduled(entry: &Loaded) -> bool {
    entry.program.is_some() && !entry.guard.blocked() && entry.info.allows(api::TASKS)
}

async fn dispatch(state: &AppState) -> Result<()> {
    let entries = &state.packages.entries;
    if !entries.values().any(scheduled) {
        return Ok(());
    }
    let ids: Vec<String> = sqlx::query_scalar(
        "SELECT plugin_id FROM plugin_runtime WHERE next_run <= now() ORDER BY next_run,plugin_id",
    )
    .fetch_all(&state.db)
    .await?;
    for id in ids {
        if let Some(entry) = entries.get(&id).filter(|e| scheduled(e))
            && let Err(error) = tick(state, entry).await
        {
            tracing::warn!(plugin=%id, %error, "插件定时任务未提交");
        }
    }
    Ok(())
}

async fn tick(state: &AppState, entry: &Loaded) -> Result<()> {
    let Ok(permit) = state.wasm_cpu.clone().try_acquire_owned() else {
        return Ok(());
    };
    let mut tx = state.db.begin().await?;
    // The row lock spans a single bounded invocation. Other replicas skip
    // it. Crashes leave neither a partial map nor a lost schedule advance.
    let row: Option<(String, i64)> = sqlx::query_as(
        "SELECT data,floor(extract(epoch FROM now()))::bigint FROM plugin_runtime
         WHERE plugin_id=$1 AND epoch=$2 AND next_run<=now() FOR UPDATE SKIP LOCKED",
    )
    .bind(&entry.info.id)
    .bind(entry.info.epoch.to_string())
    .fetch_optional(&mut *tx)
    .await?;
    let Some((raw, timestamp)) = row else {
        return Ok(());
    };
    let store = serde_json::from_str(&raw).map_err(|_| Error::internal())?;
    check_store(&store)?;
    let worker = entry.clone();
    let db = state.db.clone();
    let result = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let program = worker.program.as_ref().ok_or_else(Error::not_found)?;
        worker.invoke(&db, "定时任务", || {
            api::task(&worker.info, program, &store, timestamp)
        })
    })
    .await
    .map_err(|_| Error::internal())??;
    let data = result.storage.as_ref().map(check_store).transpose()?;
    sqlx::query(
        "UPDATE plugin_runtime SET data=coalesce($2,data),note=$3,last_run=now(),
         next_run=now() + make_interval(secs => $4::int) WHERE plugin_id=$1",
    )
    .bind(&entry.info.id)
    .bind(data)
    .bind(result.text)
    .bind(entry.info.interval.ok_or_else(Error::internal)? as i32)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn task_state_is_bounded_even_after_json_decoding() {
        let raw = r#"{"storage":{"count":"1"},"text":"ok"}"#;
        assert!(update(raw, false).is_err());
        assert_eq!(update(raw, true).unwrap().storage.unwrap()["count"], "1");
        assert!(update("", false).unwrap().storage.is_none());
        assert!(
            update(r#"{"storage":{}}"#, true)
                .unwrap()
                .storage
                .unwrap()
                .is_empty()
        );
        for invalid in [
            "[]",
            r#"{"storage":null}"#,
            r#"{"storage":{"a":1}}"#,
            r#"{"storage":{"a":"\u0000"}}"#,
            r#"{"storage":{"other.id":"x"}}"#,
            r#"{"storage":{},"storage":{}}"#,
            r#"{"sql":"SELECT 1"}"#,
            r#"{"text":"\u202ehi"}"#,
            r#"{"components":[]}"#,
        ] {
            assert!(update(invalid, true).is_err(), "{invalid}");
        }
        for n in [1016, 1017] {
            let raw = json!({"storage":{"k":"x".repeat(n)}}).to_string();
            assert_eq!(update(&raw, true).is_ok(), n == 1016);
        }
        for n in [16, 17] {
            let store: Store = (0..n).map(|i| (format!("k{i}"), "v".into())).collect();
            assert_eq!(check_store(&store).is_ok(), n == 16);
        }
        for n in [512, 513] {
            let raw = json!({"text":"x".repeat(n)}).to_string();
            assert_eq!(update(&raw, false).is_ok(), n == 512);
        }
    }

    #[test]
    fn registration_is_strict_and_never_grants_permissions() {
        let paths = ["status".to_owned()];
        for name in ["", "/admin", ".", "%2f", "a/b", "_", "Upper", "a?", "a#b"] {
            assert!(!valid_key(name), "{name}");
        }
        assert!(validate(&[], "none", Some(&paths), None).is_err());
        assert!(validate(&[], "none", None, Some(60)).is_err());
        assert!(validate(&[], "article.share", None, None).is_err());
        let wants = [api::ROUTES.into(), api::TASKS.into(), api::SHARE.into()];
        for interval in [59, 60, 86400, 86401] {
            assert_eq!(
                validate(&wants, "article.share", Some(&paths), Some(interval)).is_ok(),
                (60..=86400).contains(&interval)
            );
        }
        let mut info = Info {
            permissions: wants.to_vec(),
            ..Info::default()
        };
        assert!(!info.allows(api::SHARE));
        assert!(
            info.authorize(vec![api::TASKS.into(), api::TASKS.into()])
                .is_err()
        );
        assert!(info.authorize(vec![api::STORAGE.into()]).is_err());
        assert!(info.authorize(vec![api::ROUTES.into()]).is_ok());
        assert!(!info.allows(api::TASKS));
    }
}
