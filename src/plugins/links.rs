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
    r.mount(site::links_router());
    r.mount(admin::links_router());
    r.mount(Router::new().route("/api/links", get(api).post(account::apply_link)));
    Ok(())
});

async fn api(State(s): State<AppState>) -> Result<Response> {
    Ok(Json(list(&s).await?.as_ref()).into_response())
}

pub(crate) async fn list(s: &AppState) -> Result<Arc<Value>> {
    if !s.extensions.modules.links() {
        return Err(Error::not_found());
    }
    const QUERY: &str = r#"SELECT id,name,url,avatar,description FROM friend_links WHERE status='approved' ORDER BY "order",id"#;
    s.cached("listing:links".into(), content::rows(s, QUERY))
        .await
}
