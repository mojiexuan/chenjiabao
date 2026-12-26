use axum::{
    body::Body,
    http::{HeaderMap, StatusCode, Uri, header},
    response::{IntoResponse, Response},
};
struct Asset {
    data: &'static [u8],
    mime: &'static str,
    etag: &'static str,
    br: &'static [u8],
    gz: &'static [u8],
}
include!(concat!(env!("OUT_DIR"), "/assets.rs"));

pub async fn serve(uri: Uri, headers: HeaderMap) -> Response {
    let name = uri.path().strip_prefix("/assets/").unwrap_or("favicon.ico");
    let Some(a) = find(name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let enc = headers
        .get(header::ACCEPT_ENCODING)
        .and_then(|x| x.to_str().ok())
        .unwrap_or_default();
    let accepts = |codec: &str| {
        enc.split(',').any(|v| {
            let mut tokens = v.split(';').map(str::trim);
            tokens.next().is_some_and(|n| n.eq_ignore_ascii_case(codec))
                && tokens.all(|q| {
                    q.strip_prefix("q=")
                        .is_none_or(|n| n.parse::<f32>().is_ok_and(|n| n > 0.0 && n <= 1.0))
                })
        })
    };
    let mut response = Response::builder()
        .header(header::CONTENT_TYPE, a.mime)
        .header(header::VARY, "Accept-Encoding")
        .header("X-Content-Type-Options", "nosniff");
    let immutable = uri.query() == Some(&format!("v={VERSION}"))
        || name.ends_with(".woff2")
        || name.starts_with("chunk-");
    let tag = format!("W/\"{}\"", a.etag);
    response = response.header(header::ETAG, &tag).header(
        header::CACHE_CONTROL,
        if immutable {
            "public,max-age=31536000,immutable"
        } else {
            "public,max-age=0,must-revalidate"
        },
    );
    if headers
        .get(header::IF_NONE_MATCH)
        .is_some_and(|v| v.as_bytes() == tag.as_bytes())
    {
        return response
            .status(StatusCode::NOT_MODIFIED)
            .body(Body::empty())
            .unwrap();
    }
    let data = if !a.br.is_empty() && accepts("br") {
        response = response.header(header::CONTENT_ENCODING, "br");
        a.br
    } else if !a.gz.is_empty() && accepts("gzip") {
        response = response.header(header::CONTENT_ENCODING, "gzip");
        a.gz
    } else {
        a.data
    };
    response.body(Body::from(data)).unwrap()
}
