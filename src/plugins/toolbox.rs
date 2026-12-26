use crate::{
    AppState, Error, Result, admin, content,
    kernel::{Module, Plugin},
};
use axum::{
    Json, Router,
    extract::State,
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::Value;
use std::sync::Arc;

pub(super) const PLUGIN: Plugin = Plugin::business(Module::Toolbox, &["site", "admin"], |r| {
    r.mount(admin::toolbox_router());
    r.mount(Router::new().route("/api/toolbox", get(api)));
    Ok(())
});

async fn api(State(s): State<AppState>) -> Result<Response> {
    Ok(Json(list(&s).await?.as_ref()).into_response())
}

pub(crate) async fn list(s: &AppState) -> Result<Arc<Value>> {
    if !s.extensions.modules.toolbox() {
        return Err(Error::not_found());
    }
    const QUERY: &str = r#"SELECT c.id,c.name,jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) ORDER BY t."order",t.id) tools
        FROM tool_categories c JOIN tools t ON t.category_id=c.id GROUP BY c.id ORDER BY c."order",c.id"#;
    s.cached("listing:toolbox".into(), content::rows(s, QUERY))
        .await
}
