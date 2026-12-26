//! Only these GET routes have a public projection. Workers never receive
//! cookies, identities or client-supplied query strings when filling it.
use super::*;
use std::borrow::Cow;

const FIELD: &str = concat!(
    r#"<input type="hidden" name="_csrf" value=""#,
    "\u{1}csrf\u{2}",
    r#"">"#
);

pub(super) fn personalize<'a>(html: &'a str, ctx: &Context) -> Cow<'a, str> {
    let Some((before, after)) = html.split_once(FIELD) else {
        return Cow::Borrowed(html);
    };
    let mut result = String::with_capacity(html.len() + ctx.csrf.len());
    result.push_str(before);
    result.push_str(r#"<input type="hidden" name="_csrf" value=""#);
    result.push_str(&crate::esc(&ctx.csrf));
    result.push_str(r#"">"#);
    result.push_str(after);
    Cow::Owned(result)
}

pub(super) fn shared(path: &str, has_query: bool) -> bool {
    match path {
        "/gallery" | "/links" | "/api/gallery" | "/api/links" | "/api/toolbox" => true,
        _ => {
            !has_query
                && path
                    .strip_prefix("/api/posts/")
                    .and_then(|s| s.strip_suffix("/comments"))
                    .is_some_and(|slug| !slug.is_empty() && !slug.contains('/'))
        }
    }
}

pub(super) async fn response(
    state: &AppState,
    module: Module,
    ctx: &Context,
    path: &str,
) -> Result<Response> {
    let page = !path.starts_with("/api/");
    let key = match path {
        "/gallery" => format!(
            "public:{path}:{}:{:?}:{}",
            ctx.theme.id,
            ctx.base,
            ctx.options.gallery_intro()
        ),
        "/links" => format!(
            "public:{path}:{}:{}:{}",
            ctx.theme.id,
            ctx.settings["linkApplyEnabled"],
            ctx.options.links_intro()
        ),
        _ => format!("public:{path}"),
    };
    let data = state
        .cached(key, async {
            let mut view = View::fragment(ctx, false);
            if page {
                view.csrf = CSRF_MARKER.into();
                view.base.clone_from(&ctx.base);
                view.settings = json!({"linkApplyEnabled":ctx.settings["linkApplyEnabled"]});
            }
            let call = Call {
                action: Action::Http {
                    method: "GET".into(),
                    path: path.into(),
                    content_type: None,
                    agent: None,
                },
                view: Some(view),
                badges: None,
            };
            let (reply, bytes) = exchange(state, module, call, Bytes::new()).await?;
            if reply.status != 200 {
                let status = StatusCode::from_u16(reply.status).map_err(|_| Error::internal())?;
                let error = serde_json::from_slice::<Value>(&bytes).unwrap_or_default();
                return Err(Error::new(
                    status,
                    error["message"].as_str().unwrap_or("页面不存在"),
                ));
            }
            if page {
                serde_json::from_slice(&bytes).map_err(|_| Error::internal())
            } else {
                text(bytes).map(Value::String)
            }
        })
        .await?;
    // Never serve a completed cache fill from an already failed activation.
    state.business.worker(module)?;
    if page {
        let body = data["body"].as_str().ok_or_else(Error::internal)?;
        let html = if module == Module::Links {
            personalize(body, ctx)
        } else {
            Cow::Borrowed(body)
        };
        Ok(site::listing(ctx, path, &data, &html))
    } else {
        let body = data.as_str().ok_or_else(Error::internal)?;
        Response::builder()
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_owned()))
            .map_err(|_| Error::internal())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_public_listing_keys_are_shared() {
        for path in [
            "/me",
            "/admin/links",
            "/api/me/comments",
            "/api/admin/albums",
            "/api/posts/x/y/comments",
            "/links/admin",
            "/gallery/private",
        ] {
            assert!(!shared(path, false));
        }
        assert!(shared("/api/posts/a/comments", false));
        assert!(!shared("/api/posts/a/comments", true));
        assert!(shared("/links", true));
        assert!(FIELD.contains(CSRF_MARKER));
    }
}
