use crate::{
    AppState, Error, Result, account, admin, content,
    kernel::{Module, Plugin, Topic},
    site,
};
use axum::{
    Json, Router,
    extract::State,
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::Value;
use std::sync::Arc;

pub(super) const PLUGIN: Plugin = Plugin::business(Module::Links, &["site", "admin"], |r| {
    r.on(Topic::LinkSubmitted, i16::MIN, super::clear_public_cache);
    super::business::mount(r, Module::Links, router());
    Ok(())
});

pub(super) fn router() -> Router<AppState> {
    site::links_router()
        .merge(admin::links_router())
        .route("/api/links", get(api).post(account::apply_link))
}

async fn api(State(s): State<AppState>) -> Result<Response> {
    Ok(Json(list(&s).await?.as_ref()).into_response())
}

pub(crate) async fn list(s: &AppState) -> Result<Arc<Value>> {
    if !s.extensions.modules.links() {
        return Err(Error::not_found());
    }
    const QUERY: &str = r#"SELECT id,name,url,avatar,description FROM friend_links WHERE status='approved' ORDER BY "order",id"#;
    content::rows(s, QUERY).await.map(Arc::new)
}
