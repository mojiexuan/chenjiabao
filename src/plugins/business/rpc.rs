//! Private application protocol. Only typed operations, a host-selected
//! request context and raw body bytes cross the pipe. Never proxy cookies,
//! bearer tokens, SQL strings or the client's choice of identity.
mod public;
use super::{Query, aggregate};
use crate::{
    AppState, Context, Error, Result, account, admin,
    kernel::{Event, Module, Modules, Registrar},
    plugins::options::Options,
    site,
    state::RequestContext,
    themes,
};
use axum::{
    Extension, Router,
    body::{Body, Bytes, to_bytes},
    extract::Request,
    http::{HeaderMap, HeaderName, Method, StatusCode, header},
    middleware::{self, Next},
    response::Response,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{cell::RefCell, sync::Arc, time::Duration};
use tower_service::Service;

#[derive(Serialize, Deserialize)]
struct View {
    options: Options,
    theme: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    theme_pack: Option<themes::Manifest>,
    modules: Modules,
    user: Option<Value>,
    csrf: String,
    nonce: String,
    settings: Value,
    socials: Value,
    base: String,
    ip: String,
}

impl View {
    // Embedded components have no use for the site configuration, account
    // email, IP or session data. The comment form only needs a display name.
    fn fragment(ctx: &Context, comments: bool) -> Self {
        let mut view = Self {
            options: (*ctx.options).clone(),
            theme: ctx.theme.id.into(),
            theme_pack: None,
            modules: ctx.modules,
            user: None,
            csrf: String::new(),
            nonce: String::new(),
            settings: Value::Null,
            socials: Value::Null,
            base: String::new(),
            ip: String::new(),
        };
        if comments {
            view.settings = json!({
                "commentsEnabled": ctx.settings["commentsEnabled"],
                "commentsRequireApproval": ctx.settings["commentsRequireApproval"]
            });
            view.user = ctx.user.as_ref().map(|u| json!({"name": u["name"]}));
            view.csrf.clone_from(&ctx.csrf);
        }
        view
    }

    fn new(ctx: &Context) -> Self {
        Self {
            options: (*ctx.options).clone(),
            theme: ctx.theme.id.into(),
            theme_pack: ctx.theme_pack.as_ref().map(|p| p.manifest.clone()),
            modules: ctx.modules,
            user: ctx.user.clone(),
            csrf: ctx.csrf.clone(),
            nonce: ctx.nonce.clone(),
            settings: (*ctx.settings).clone(),
            socials: (*ctx.socials).clone(),
            base: ctx.base.clone(),
            ip: ctx.ip.clone(),
        }
    }
    fn context(self) -> Result<Context> {
        Ok(Arc::new(RequestContext {
            options: Arc::new(self.options),
            theme: themes::find(&self.theme).ok_or_else(Error::internal)?,
            theme_pack: self
                .theme_pack
                .map(themes::Pack::checked)
                .transpose()?
                .map(Arc::new),
            modules: self.modules,
            navigation: Arc::new(site::Navigation::new(self.modules)),
            user: self.user,
            token: None,
            csrf: self.csrf,
            nonce: self.nonce,
            settings: Arc::new(self.settings),
            socials: Arc::new(self.socials),
            base: self.base,
            ip: self.ip,
        }))
    }
}

#[derive(Serialize, Deserialize)]
enum Action {
    ValidateSubmission(Option<String>),
    Query(Query),
    FirstPage(i32),
    Article {
        id: i32,
        slug: String,
        page: Value,
        query: String,
    },
    MyComments {
        page: Option<i64>,
        per_page: Option<i64>,
    },
    Toolbox(u8),
    Http {
        method: String,
        path: String,
        content_type: Option<String>,
        agent: Option<String>,
    },
}

#[derive(Serialize, Deserialize)]
struct Call {
    action: Action,
    view: Option<View>,
    badges: Option<(i64, i64)>,
}

#[derive(Serialize, Deserialize)]
enum Change {
    Admin(String, Option<i32>),
    Comment(i32, i32, bool),
    Link,
}

#[derive(Serialize, Deserialize, Default)]
struct Effects {
    notification: Option<(String, String, String)>,
    changes: Vec<Change>,
    cleanup: Vec<String>,
    #[serde(skip)]
    badges: Option<(i64, i64)>,
}

tokio::task_local! {
    static EFFECTS: RefCell<Effects>;
}

pub(super) fn badges() -> Option<(i64, i64)> {
    EFFECTS
        .try_with(|effects| effects.borrow().badges)
        .ok()
        .flatten()
}

pub(crate) fn record(event: Event<'_>) -> bool {
    EFFECTS
        .try_with(|effects| {
            effects.borrow_mut().changes.push(match event {
                Event::AdminChanged { resource, id } => Change::Admin(resource.into(), id),
                Event::CommentCreated {
                    post_id,
                    id,
                    approved,
                } => Change::Comment(post_id, id, approved),
                Event::LinkSubmitted => Change::Link,
            });
        })
        .is_ok()
}

pub(crate) fn defer_cleanup(files: &mut Vec<String>) {
    let _ = EFFECTS.try_with(|effects| effects.borrow_mut().cleanup.append(files));
}

pub(crate) fn notify(email: &str, subject: String, body: String) {
    EFFECTS.with(|effects| {
        effects.borrow_mut().notification = Some((email.to_owned(), subject, body))
    });
}

impl Effects {
    fn apply(self, state: &AppState, module: Module) -> Result<()> {
        for change in self.changes {
            match change {
                Change::Admin(name, id) if Module::resource(&name) == Some(module) => {
                    state.emit(Event::AdminChanged {
                        resource: &name,
                        id,
                    })
                }
                Change::Comment(post_id, id, approved) if module == Module::Comments => {
                    state.emit(Event::CommentCreated {
                        post_id,
                        id,
                        approved,
                    })
                }
                Change::Link if module == Module::Links => state.emit(Event::LinkSubmitted),
                _ => return Err(Error::internal()),
            }
        }
        if matches!(module, Module::Comments | Module::Links)
            && let Some((email, subject, body)) = self.notification
        {
            account::notify(&email, subject, body);
        }
        if !self.cleanup.is_empty() && module == Module::Gallery {
            tokio::spawn(async move {
                for key in self.cleanup {
                    if account::delete_object(&key).await.is_err() {
                        tracing::warn!("部分媒体文件清理失败");
                    }
                }
            });
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize, Default)]
struct Reply {
    status: u16,
    error: Option<String>,
    content_type: Option<String>,
    location: Option<String>,
    allow: Option<String>,
    effects: Effects,
}

// The outer frame has a size limit. Keep binary bodies unencoded and split
// them from bounded metadata without copying on the receiving side.
fn encode(meta: &impl Serialize, payload: &[u8]) -> Result<Bytes> {
    let mut out = vec![0; 4];
    serde_json::to_writer(&mut out, meta).map_err(|_| Error::internal())?;
    let len = u32::try_from(out.len() - 4).map_err(|_| Error::internal())?;
    out[..4].copy_from_slice(&len.to_le_bytes());
    out.extend_from_slice(payload);
    Ok(out.into())
}

fn decode<T: DeserializeOwned>(input: Bytes) -> Result<(T, Bytes)> {
    let Some((size, rest)) = input.split_first_chunk::<4>() else {
        return Err(Error::internal());
    };
    let n = u32::from_le_bytes(*size) as usize;
    let meta = rest.get(..n).ok_or_else(Error::internal)?;
    Ok((
        serde_json::from_slice(meta).map_err(|_| Error::internal())?,
        input.slice(n + 4..),
    ))
}

async fn exchange(
    state: &AppState,
    module: Module,
    call: Call,
    body: Bytes,
) -> Result<(Reply, Bytes)> {
    let worker = state.business.worker(module)?;
    let bytes = worker.call(encode(&call, &body)?).await?;
    let (mut reply, payload): (Reply, _) = decode(bytes).inspect_err(|_| worker.fail())?;
    std::mem::take(&mut reply.effects)
        .apply(state, module)
        .inspect_err(|_| worker.fail())?;
    if let Some(error) = reply.error {
        return Err(Error::new(
            StatusCode::from_u16(reply.status).map_err(|_| Error::internal())?,
            error,
        ));
    }
    Ok((reply, payload))
}

async fn optional(
    s: &AppState,
    module: Module,
    action: Action,
    view: Option<View>,
) -> Result<Bytes> {
    let call = Call {
        action,
        view,
        badges: None,
    };
    // Don't make a core page wait for a blocked DB or the worker's hard
    // deadline. The supervisor keeps tracking the outstanding frame.
    let (_, bytes) = tokio::time::timeout(
        Duration::from_millis(450),
        exchange(s, module, call, Bytes::new()),
    )
    .await
    .map_err(|_| Error::new(StatusCode::SERVICE_UNAVAILABLE, "插件响应超时"))??;
    Ok(bytes)
}

pub(crate) async fn query(s: &AppState, module: Module, operation: Query) -> Result<Value> {
    let bytes = optional(s, module, Action::Query(operation), None).await?;
    serde_json::from_slice(&bytes).map_err(|_| Error::internal())
}

pub(crate) async fn first_page(s: &AppState, id: i32) -> Option<Value> {
    let bytes = optional(s, Module::Comments, Action::FirstPage(id), None)
        .await
        .ok()?;
    serde_json::from_slice(&bytes).ok()
}

pub(crate) async fn my_comments(
    s: &AppState,
    ctx: &Context,
    page: Option<i64>,
    per_page: Option<i64>,
) -> Result<String> {
    let call = Call {
        action: Action::MyComments { page, per_page },
        view: Some(View::new(ctx)),
        badges: None,
    };
    let (_, bytes) = exchange(s, Module::Comments, call, Bytes::new()).await?;
    String::from_utf8(bytes.to_vec()).map_err(|_| Error::internal())
}

fn text(bytes: Bytes) -> Result<String> {
    String::from_utf8(bytes.to_vec()).map_err(|_| Error::internal())
}

pub(crate) async fn toolbox(s: &AppState, ctx: &Context, index: u8) -> String {
    if !ctx.modules.toolbox() || s.business.worker(Module::Toolbox).is_err() {
        return String::new();
    }
    let key = format!(
        "toolbox:{index}:{}:{}",
        ctx.theme.id,
        ctx.options.toolbox_html()
    );
    s.cached(key, async {
        let html = text(
            optional(
                s,
                Module::Toolbox,
                Action::Toolbox(index),
                Some(View::fragment(ctx, false)),
            )
            .await?,
        )?;
        Ok(Value::String(html))
    })
    .await
    .ok()
    .and_then(|v| v.as_str().map(str::to_owned))
    .unwrap_or_default()
}

const CSRF_MARKER: &str = "\u{1}csrf\u{2}";

pub(crate) async fn article(
    s: &AppState,
    ctx: &Context,
    data: &Value,
    query: &str,
) -> Result<String> {
    if !ctx.modules.comments()
        || data.get("comments").is_none()
        || s.business.worker(Module::Comments).is_err()
    {
        return Ok(String::new());
    }
    let post = &data["post"];
    let id = post["id"].as_i64().ok_or_else(Error::internal)? as i32;
    let slug = post["slug"].as_str().ok_or_else(Error::internal)?;
    // Cache only an anonymous first-page template. No identity, token or
    // request-specific data is ever stored in the shared cache.
    let shared = ctx.user.is_none() && query.is_empty();
    let render = async {
        let action = Action::Article {
            id,
            slug: slug.into(),
            page: data["comments"].clone(),
            query: query.into(),
        };
        let mut view = View::fragment(ctx, true);
        if shared {
            view.csrf = CSRF_MARKER.into();
        }
        let bytes = optional(s, Module::Comments, action, Some(view)).await?;
        text(bytes)
    };
    let result = if shared {
        let key = format!(
            "comments:{id}:{slug}:{}:{}:{}:{}",
            ctx.theme.id,
            ctx.settings["commentsEnabled"],
            ctx.settings["commentsRequireApproval"],
            ctx.options.comments_html()
        );
        s.cached(key, async { render.await.map(Value::String) })
            .await
            .map(|v| public::personalize(v.as_str().unwrap_or_default(), ctx).into_owned())
    } else {
        render.await
    };
    match result {
        Err(e)
            if e.status.is_server_error()
                || !s
                    .business
                    .get(Module::Comments)
                    .is_some_and(|p| p.healthy()) =>
        {
            Ok(String::new())
        }
        other => other,
    }
}

fn header_text(headers: &HeaderMap, name: HeaderName) -> Option<String> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(String::from)
}

pub(crate) fn mount(r: &mut Registrar<'_>, module: Module, routes: Router<AppState>) {
    debug_assert!(r.modules().has(module));
    // The normal Axum router still owns pattern matching and method checks.
    // A failed call never falls through to an in-process handler.
    r.mount(routes.route_layer(middleware::from_fn(
        move |Extension(state): Extension<AppState>, request: Request, _next: Next| async move {
            forward(&state, module, request).await
        },
    )));
}

// Legacy clients percent-encode resource names on the shared admin fallback.
pub(crate) fn encoded_owner(path: &str) -> Option<Module> {
    let path = path.strip_prefix("/api/admin/")?;
    if !path.contains('%') {
        return None;
    }
    let suffix = percent_encoding::percent_decode_str(path)
        .decode_utf8()
        .ok()?;
    let mut parts = suffix.split('/');
    let kind = parts.next()?;
    Module::resource(if kind == "bulk" { parts.next()? } else { kind })
}

pub(crate) async fn forward(
    state: &AppState,
    module: Module,
    request: Request,
) -> Result<Response> {
    state.business.worker(module)?;
    let (parts, body) = request.into_parts();
    let ctx = parts
        .extensions
        .get::<Context>()
        .ok_or_else(Error::internal)?;
    if matches!(parts.method, Method::GET | Method::HEAD)
        && public::shared(parts.uri.path(), parts.uri.query().is_some())
    {
        return public::response(state, module, ctx, parts.uri.path()).await;
    }
    let badges = if parts.uri.path().starts_with("/admin/") {
        Some(admin::badges(state, ctx.modules).await?)
    } else {
        None
    };
    let write = !matches!(parts.method, Method::GET | Method::HEAD | Method::OPTIONS);
    let call = Call {
        action: Action::Http {
            path: parts
                .uri
                .path_and_query()
                .ok_or_else(Error::not_found)?
                .as_str()
                .into(),
            method: parts.method.to_string(),
            content_type: header_text(&parts.headers, header::CONTENT_TYPE),
            agent: header_text(&parts.headers, header::USER_AGENT),
        },
        view: Some(View::new(ctx)),
        badges,
    };
    let body = to_bytes(body, 3 << 20)
        .await
        .map_err(|_| Error::new(StatusCode::PAYLOAD_TOO_LARGE, "请求内容过大"))?;
    if parts.method == Method::POST && matches!(parts.uri.path(), "/api/comments" | "/api/links") {
        let check = Call {
            action: Action::ValidateSubmission(header_text(&parts.headers, header::CONTENT_TYPE)),
            view: Some(View::new(ctx)),
            badges: None,
        };
        exchange(state, module, check, body.clone()).await?;
        account::charge_submission(state, ctx, module).await?;
    }
    let (reply, bytes) = if write {
        // Preserve post-commit invalidation even if a client disconnects.
        let s = state.clone();
        tokio::spawn(async move { exchange(&s, module, call, body).await })
            .await
            .map_err(|_| Error::internal())??
    } else {
        exchange(state, module, call, body).await?
    };
    let mut response = Response::builder().status(reply.status);
    for (name, value) in [
        (header::CONTENT_TYPE, reply.content_type),
        (header::LOCATION, reply.location),
        (header::ALLOW, reply.allow),
    ] {
        if let Some(value) = value {
            response = response.header(name, value);
        }
    }
    response
        .body(Body::from(bytes))
        .map_err(|_| Error::internal())
}

pub(super) async fn dispatch(
    module: Module,
    s: AppState,
    routes: Router,
    input: Bytes,
) -> Result<Bytes> {
    let (call, body): (Call, _) = decode(input)?;
    let effects = RefCell::new(Effects {
        badges: call.badges,
        ..Default::default()
    });
    EFFECTS
        .scope(effects, async move {
            let (mut reply, bytes) = match execute(module, s, routes, call, body).await {
                Ok(response) => response,
                Err(error) => (
                    Reply {
                        status: error.status.as_u16(),
                        error: Some(error.message),
                        ..Default::default()
                    },
                    Bytes::new(),
                ),
            };
            reply.effects = EFFECTS.with(|effects| effects.take());
            let output = encode(&reply, &bytes)?;
            if output.len() <= super::transport::MAX_OUTPUT {
                Ok(output)
            } else {
                encode(
                    &Reply {
                        status: 503,
                        error: Some("插件响应过大".into()),
                        ..Default::default()
                    },
                    &[],
                )
            }
        })
        .await
}

async fn execute(
    module: Module,
    s: AppState,
    mut routes: Router,
    call: Call,
    body: Bytes,
) -> Result<(Reply, Bytes)> {
    let ctx = || call.view.ok_or_else(Error::internal)?.context();
    let reply = Reply {
        status: 200,
        ..Default::default()
    };
    let bytes = match call.action {
        Action::ValidateSubmission(content_type) => {
            let mut headers = HeaderMap::new();
            if let Some(value) = content_type {
                headers.insert(
                    header::CONTENT_TYPE,
                    value.parse().map_err(|_| Error::internal())?,
                );
            }
            account::validate_submission(module, &ctx()?, &headers, &body)?;
            Bytes::new()
        }
        Action::Query(operation) => {
            serde_json::to_vec(&aggregate::execute(&s, module, operation).await?)
                .map_err(|_| Error::internal())?
                .into()
        }
        Action::FirstPage(id) if module == Module::Comments => {
            let page = crate::plugins::comments::comment_page(&s, id, 1, 10).await?;
            serde_json::to_vec(&page)
                .map_err(|_| Error::internal())?
                .into()
        }
        Action::Article {
            id,
            slug,
            page,
            query,
        } if module == Module::Comments => {
            let data = json!({"post":{"id":id,"slug":slug},"comments":page});
            site::comments::for_article(&s, &ctx()?, &data, &query)
                .await?
                .into()
        }
        Action::MyComments { page, per_page } if module == Module::Comments => {
            account::comments_panel(&s, &ctx()?, page, per_page)
                .await?
                .into()
        }
        Action::Toolbox(index) if module == Module::Toolbox => {
            site::toolbox::render(&s, &ctx()?, index).await.into()
        }
        Action::Http {
            method,
            path,
            content_type,
            agent,
        } => {
            if encoded_owner(path.split('?').next().unwrap_or_default())
                .is_some_and(|owner| owner != module)
            {
                return Err(Error::not_found());
            }
            let mut request = Request::builder()
                .method(method.as_str())
                .uri(path)
                .extension(ctx()?);
            if let Some(value) = content_type {
                request = request.header(header::CONTENT_TYPE, value);
            }
            if let Some(value) = agent {
                request = request.header(header::USER_AGENT, value);
            }
            let request = request
                .body(Body::from(body))
                .map_err(|_| Error::internal())?;
            let response = routes.call(request).await.unwrap();
            let (parts, body) = response.into_parts();
            let meta = Reply {
                status: parts.status.as_u16(),
                content_type: header_text(&parts.headers, header::CONTENT_TYPE),
                location: header_text(&parts.headers, header::LOCATION),
                allow: header_text(&parts.headers, header::ALLOW),
                ..Default::default()
            };
            return Ok((
                meta,
                to_bytes(body, 16 << 20)
                    .await
                    .map_err(|_| Error::internal())?,
            ));
        }
        _ => return Err(Error::not_found()),
    };
    Ok((reply, bytes))
}
