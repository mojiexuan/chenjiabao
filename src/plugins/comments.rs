use crate::{
    AppState, Error, Result, account, admin, content,
    kernel::{Module, Plugin, Topic},
    site,
};
use axum::{
    Json, Router,
    extract::{Path, RawQuery, State},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::{Value, json};
use std::sync::Arc;

pub(super) const PLUGIN: Plugin = Plugin::business(Module::Comments, &["site", "admin"], |r| {
    r.on(Topic::CommentCreated, i16::MIN, super::clear_public_cache);
    r.mount(site::comments_router());
    r.mount(admin::comments_router());
    r.mount(
        Router::new()
            .route("/api/comments", post(account::comment))
            .route("/api/me/comments", get(account::my_comments))
            .route("/api/posts/{slug}/comments", get(api)),
    );
    Ok(())
});

async fn api(
    State(s): State<AppState>,
    Path(slug): Path<String>,
    RawQuery(query): RawQuery,
) -> Result<Response> {
    Ok(Json(
        list(&s, &slug, query.as_deref().unwrap_or_default())
            .await?
            .as_ref(),
    )
    .into_response())
}

pub(crate) async fn list(s: &AppState, slug: &str, query: &str) -> Result<Arc<Value>> {
    if !s.extensions.modules.comments() {
        return Err(Error::not_found());
    }
    let slug = content::checked_slug(slug)?;
    let p = content::params(query);
    let page = content::num(&p, "page", 1, 10000)?;
    let limit = content::num(&p, "limit", 10, 50)?;
    let id: i32 = sqlx::query_scalar(&format!(
        "SELECT id FROM posts p WHERE {} AND slug=$1",
        content::LIVE
    ))
    .bind(slug)
    .fetch_one(&s.db)
    .await?;
    comment_page(s, id, page, limit).await.map(Arc::new)
}

pub(crate) async fn first_page(s: &AppState, id: i32) -> Result<Option<Value>> {
    if !s.extensions.modules.comments() {
        return Ok(None);
    }
    comment_page(s, id, 1, 10).await.map(Some)
}

async fn comment_page(s: &AppState, id: i32, page: i64, limit: i64) -> Result<Value> {
    let mut result:Value=sqlx::query_scalar(r#"WITH RECURSIVE thread AS (
      (SELECT id,parent_id,author_name,author_email,author_website,content,is_author,created_at FROM comments
        WHERE post_id=$1 AND status='approved' AND parent_id IS NULL ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3)
      UNION ALL
      SELECT c.id,c.parent_id,c.author_name,c.author_email,c.author_website,c.content,c.is_author,c.created_at
        FROM comments c JOIN thread t ON c.parent_id=t.id WHERE c.post_id=$1 AND c.status='approved'
    ) SELECT jsonb_build_object(
        'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'parentId',parent_id,'authorName',author_name,
        'emailHash',author_email,'authorWebsite',author_website,'content',content,'isAuthor',is_author,'createdAt',created_at)
        ORDER BY (parent_id IS NULL) DESC,CASE WHEN parent_id IS NULL THEN created_at END DESC,created_at,id) FROM thread),'[]'),
        'totalRoots',count(*) FILTER (WHERE parent_id IS NULL),'total',count(*)) FROM comments
        WHERE post_id=$1 AND status='approved'"#).bind(id).bind(limit).bind((page-1)*limit).fetch_one(&s.db).await?;
    for item in result["items"].as_array_mut().into_iter().flatten() {
        item["emailHash"] = json!(account::email_hash(&account::decrypt_email(
            item["emailHash"].as_str().unwrap_or_default()
        )));
    }
    result["page"] = json!(page);
    result["perPage"] = json!(limit);
    Ok(result)
}
