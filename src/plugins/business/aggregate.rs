//! Shared pages ask each owner for a projection. Never combine optional
//! tables with a core SQL query, or send a SQL string over the pipe.
use crate::{AppState, Error, Result, kernel::Module};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Serialize, Deserialize)]
pub(crate) enum Query {
    PhotoCount,
    AlbumSlugs,
    SearchAlbums(String),
    Dashboard,
    Pending,
    UserCommentCounts(Vec<i32>),
}

/// A missing optional projection must not make a core page fail.
pub(crate) async fn optional(s: &AppState, module: Module, operation: Query) -> Option<Value> {
    if !s.extensions.modules.has(module) {
        return None;
    }
    match super::query(s, module, operation).await {
        Ok(v) => Some(v),
        Err(error) => {
            tracing::warn!(plugin = module.id(), %error, "跳过不可用的插件汇总");
            None
        }
    }
}

// Runs only in the selected worker. Check the operation against the actual
// child identity independently of the host's decision to send the request.
pub(super) async fn execute(s: &AppState, module: Module, operation: Query) -> Result<Value> {
    use Module::{Comments, Gallery, Links};
    let sql = match (module, operation) {
        (Gallery, Query::PhotoCount) => {
            "SELECT to_jsonb(count(*)) FROM photos ph JOIN albums a ON ph.album_id=a.id WHERE a.visible"
        }
        (Gallery, Query::AlbumSlugs) => {
            r#"SELECT coalesce(jsonb_agg(slug ORDER BY "order", created_at DESC),'[]') FROM albums WHERE visible"#
        }
        (Gallery, Query::SearchAlbums(q)) if q.chars().count() <= 60 => {
            return Ok(sqlx::query_scalar(
                "SELECT coalesce(jsonb_agg(x),'[]') FROM (SELECT slug,title FROM albums WHERE visible AND title ILIKE $1 ORDER BY id LIMIT 5) x",
            )
            .bind(format!("%{q}%"))
            .fetch_one(&s.db)
            .await?);
        }
        (Comments, Query::UserCommentCounts(ids)) if ids.len() <= 100 => {
            return Ok(sqlx::query_scalar(
                "SELECT coalesce(jsonb_object_agg(user_id,n),'{}') FROM
                 (SELECT user_id,count(*) n FROM comments WHERE user_id=ANY($1) GROUP BY user_id) c",
            )
            .bind(ids)
            .fetch_one(&s.db)
            .await?);
        }
        (Comments, Query::Pending) => {
            "SELECT to_jsonb(count(*)) FROM comments WHERE status='pending'"
        }
        (Links, Query::Pending) => {
            "SELECT to_jsonb(count(*)) FROM friend_links WHERE status='pending'"
        }
        (Gallery, Query::Dashboard) => {
            "SELECT jsonb_build_object('photos',(SELECT count(*) FROM photos),'albums',(SELECT count(*) FROM albums))"
        }
        (Links, Query::Dashboard) => {
            "SELECT jsonb_build_object('approved',count(*) FILTER(WHERE status='approved'),
             'pending',count(*) FILTER(WHERE status='pending')) FROM friend_links"
        }
        (Comments, Query::Dashboard) => {
            "WITH today AS (SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date AS day),
             days AS (SELECT day-i AS d FROM today,generate_series(0,13) i),
             counts AS (SELECT (created_at AT TIME ZONE 'Asia/Shanghai')::date d,count(*) n
                FROM comments WHERE created_at>=now()-interval '14 days' GROUP BY 1)
             SELECT jsonb_build_object(
               'summary',(SELECT jsonb_build_object('approved',count(*) FILTER(WHERE status='approved'),
                  'pending',count(*) FILTER(WHERE status='pending'),'spam',count(*) FILTER(WHERE status='spam')) FROM comments),
               'trend',jsonb_agg(jsonb_build_object('label',to_char(d,'MM-DD'),'value',coalesce(n,0)) ORDER BY d))
             FROM days LEFT JOIN counts USING(d)"
        }
        _ => return Err(Error::not_found()),
    };
    Ok(sqlx::query_scalar(sql).fetch_one(&s.db).await?)
}
