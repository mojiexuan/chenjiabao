use crate::{
    AppState, Error, Result, admin, content,
    kernel::{Module, Plugin},
    site,
};
use axum::{
    Json, Router,
    extract::{Path, State},
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::{Value, json};
use std::sync::Arc;

pub(super) const PLUGIN: Plugin = Plugin::business(Module::Gallery, &["site", "admin"], |r| {
    super::business::mount(r, Module::Gallery, router());
    Ok(())
});

pub(super) fn router() -> Router<AppState> {
    site::gallery_router()
        .merge(admin::gallery_router())
        .route("/api/gallery", get(api))
        .route("/api/gallery/{slug}", get(detail))
}

async fn api(State(s): State<AppState>) -> Result<Response> {
    Ok(Json(index(&s).await?.as_ref()).into_response())
}

async fn detail(State(s): State<AppState>, Path(slug): Path<String>) -> Result<Response> {
    Ok(Json(album(&s, &slug).await?.as_ref()).into_response())
}

const ALBUMS: &str = r#"SELECT a.id,a.slug,a.title,a.description,a.cover_image "coverImage",count(p.id) "photoCount"
         FROM albums a LEFT JOIN photos p ON p.album_id=a.id WHERE a.visible GROUP BY a.id ORDER BY a."order",a.created_at DESC"#;
const PHOTOS: &str = r#"SELECT p.id,p.url,p.width,p.height,p.caption,p.location,p.taken_at "takenAt"
         FROM photos p JOIN albums a ON a.id=p.album_id AND a.visible ORDER BY p.taken_at DESC,p.id DESC LIMIT 48"#;

pub(crate) async fn index(s: &AppState) -> Result<Arc<Value>> {
    if !s.extensions.modules.gallery() {
        return Err(Error::not_found());
    }
    let (albums, photos) = tokio::try_join!(content::rows(s, ALBUMS), content::rows(s, PHOTOS))?;
    Ok(Arc::new(json!({"albums":albums,"photos":photos})))
}

pub(crate) async fn album(s: &AppState, slug: &str) -> Result<Arc<Value>> {
    if !s.extensions.modules.gallery() {
        return Err(Error::not_found());
    }
    let slug = content::checked_slug(slug)?;
    Ok(Arc::new(sqlx::query_scalar(r#"SELECT jsonb_build_object('id',a.id,'slug',a.slug,'title',a.title,
    'description',a.description,'coverImage',a.cover_image,'photos',coalesce((SELECT jsonb_agg(
    jsonb_build_object('id',id,'url',url,'width',width,'height',height,'caption',caption,'location',location,'takenAt',taken_at)
    ORDER BY "order",taken_at DESC,id DESC) FROM photos WHERE album_id=a.id),'[]')) FROM albums a WHERE a.visible AND a.slug=$1"#)
    .bind(slug).fetch_one(&s.db).await?))
}
