//! Two fixed host routes dispatch only to manifest-declared, authorized names.
//! The guest receives a canonical path, never the actual HTTP request.
use super::{Info, Program, api};
use crate::{AppState, Context, Error, Result, esc};
use axum::{
    Extension, Json, Router,
    extract::{OriginalUri, Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use serde::Deserialize;
use serde_json::{Map, Value, json};

pub(crate) fn router() -> Router<AppState> {
    Router::new()
        .route("/plugins/{id}/{route}", get(dispatch))
        .route("/api/plugins/{id}/{route}", get(dispatch))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Payload {
    json: Map<String, Value>,
}

fn payload(raw: &str) -> Result<Option<Payload>> {
    if raw.is_empty() {
        return Ok(None);
    }
    if !raw.trim_start().starts_with('{') {
        return Err(Error::bad_request("插件 API 需返回 JSON 对象"));
    }
    serde_json::from_str(raw)
        .map(Some)
        .map_err(|_| Error::bad_request("插件 API 需返回仅包含 json 对象的响应"))
}

pub(super) fn probe(data: &api::Snapshot, info: &Info, program: &Program) -> Result<()> {
    for route in &info.routes {
        let path = format!("/plugins/{}/{route}", info.id);
        data.render(info, program, "route", &info.name, &path)?;
        payload(&data.call(info, program, "api", &info.name, &format!("/api{path}"))?)?;
    }
    Ok(())
}

async fn dispatch(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
    Path((id, route)): Path<(String, String)>,
    OriginalUri(uri): OriginalUri,
) -> Result<Response> {
    let entry = state
        .packages
        .entries
        .get(&id)
        .filter(|p| {
            !p.guard.blocked()
                && p.info.enabled
                && p.info.allows(api::ROUTES)
                && p.info.routes.contains(&route)
        })
        .ok_or_else(Error::not_found)?
        .clone();
    let path = format!("/plugins/{id}/{route}");
    let api = uri.path() == format!("/api{path}");
    if !api && uri.path() != path {
        return Err(Error::not_found());
    }
    let program = entry.program.clone().ok_or_else(Error::not_found)?;
    let data = api::Needs::collect(std::iter::once(&entry.info))
        .route(&state, &ctx.settings)
        .await?;
    let permit = state
        .wasm_cpu
        .clone()
        .try_acquire_owned()
        .map_err(|_| Error::new(StatusCode::SERVICE_UNAVAILABLE, "插件繁忙，请稍后重试"))?;
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let info = &entry.info;
        let title = &info.name;
        if api {
            let result = entry.invoke(&db, "公开接口", || {
                payload(&data.call(info, &program, "api", title, &format!("/api{path}"))?)
            })?.ok_or_else(Error::not_found)?;
            return Ok(Json(result.json).into_response());
        }
        let html = entry.invoke(&db, "公开页面", || {
            data.render(info, &program, "route", title, &path)
        })?;
        if html.is_empty() {
            return Err(Error::not_found());
        }
        let body = format!(
            r#"<article data-extension="{id}" class="container-page py-16 [overflow-wrap:anywhere]"><h1 class="mb-8 font-serif text-2xl">{}</h1><div class="whitespace-pre-wrap">{html}</div></article>"#,
            esc(title),
        );
        Ok(crate::site::listing(&ctx, &path, &json!({"title":title}), &body))
    }).await.map_err(|_| Error::internal())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_explicit_json_objects_are_public_responses() {
        assert!(payload("").unwrap().is_none());
        assert_eq!(
            payload(r#"{"json":{"items":[1,2]}}"#)
                .unwrap()
                .unwrap()
                .json["items"],
            json!([1, 2])
        );
        for raw in [
            "[{}]",
            "{}",
            r#"{"json":"x"}"#,
            r#"{"json":[]}"#,
            r#"{"json":{},"json":{}}"#,
            r#"{"json":{},"headers":{}}"#,
            r#"{"json":{},"storage":{}}"#,
        ] {
            assert!(payload(raw).is_err(), "{raw}");
        }
    }
}
