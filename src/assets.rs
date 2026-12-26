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

// RFC 9110 qvalues have at most three fractional digits. Invalid weights
// must never enable an explicitly refused encoding via a wildcard.
fn weight(param: &str) -> u16 {
    let Some((key, value)) = param.split_once('=') else {
        return 0;
    };
    if !key.trim().eq_ignore_ascii_case("q") {
        return 0;
    }
    let value = value.trim();
    let (whole, fraction) = value.split_once('.').unwrap_or((value, ""));
    if fraction.len() > 3 || !fraction.bytes().all(|b| b.is_ascii_digit()) {
        return 0;
    }
    let n = fraction
        .bytes()
        .zip([100, 10, 1])
        .map(|(b, factor)| u16::from(b - b'0') * factor)
        .sum();
    match whole {
        "1" if n == 0 => 1000,
        "0" => n,
        _ => 0,
    }
}

fn negotiate(a: &Asset, headers: &HeaderMap) -> Option<(&'static str, &'static [u8])> {
    let mut weights = [None; 4];
    for field in headers.get_all(header::ACCEPT_ENCODING) {
        let Ok(field) = field.to_str() else { continue };
        for entry in field.split(',') {
            let (name, q) = entry
                .split_once(';')
                .map_or((entry, 1000), |(n, q)| (n, weight(q)));
            if let Some(i) = ["br", "gzip", "identity", "*"]
                .iter()
                .position(|c| name.trim().eq_ignore_ascii_case(c))
            {
                weights[i] = Some(q);
            }
        }
    }
    let [br, gzip, identity, any] = weights;
    let br = if a.br.is_empty() {
        0
    } else {
        br.or(any).unwrap_or(0)
    };
    let gzip = if a.gz.is_empty() {
        0
    } else {
        gzip.or(any).unwrap_or(0)
    };
    // Implicit identity is the fallback. Prefer Brotli for equal weights.
    let raw = identity.unwrap_or(u16::from(any != Some(0)));
    match br.max(gzip).max(raw) {
        0 => None,
        q if q == br => Some(("br", a.br)),
        q if q == gzip => Some(("gzip", a.gz)),
        _ => Some(("", a.data)),
    }
}

pub async fn serve(uri: Uri, headers: HeaderMap) -> Response {
    let name = uri.path().strip_prefix("/assets/").unwrap_or("favicon.ico");
    let Some(a) = find(name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Some((encoding, data)) = negotiate(&a, &headers) else {
        return (
            StatusCode::NOT_ACCEPTABLE,
            [(header::VARY, "Accept-Encoding")],
        )
            .into_response();
    };
    let mut response = Response::builder()
        .header(header::CONTENT_TYPE, a.mime)
        .header(header::VARY, "Accept-Encoding")
        .header("X-Content-Type-Options", "nosniff");
    let immutable = uri.query().and_then(|q| q.strip_prefix("v=")) == Some(VERSION)
        || name.ends_with(".woff2")
        || name.starts_with("chunk-");
    response = response.header(header::ETAG, a.etag).header(
        header::CACHE_CONTROL,
        if immutable {
            "public,max-age=31536000,immutable"
        } else {
            "public,max-age=0,must-revalidate"
        },
    );
    if headers
        .get_all(header::IF_NONE_MATCH)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(',').map(str::trim))
        .any(|v| v == "*" || v == a.etag || v == &a.etag[2..])
    {
        return response
            .status(StatusCode::NOT_MODIFIED)
            .body(Body::empty())
            .unwrap();
    }
    if !encoding.is_empty() {
        response = response.header(header::CONTENT_ENCODING, encoding);
    }
    response.body(Body::from(data)).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encoding_preferences_and_exclusions() {
        let asset = find("main.css").unwrap();
        for (accept, expected) in [
            ("", Some("")),
            ("br, gzip", Some("br")),
            ("br;q=0.5, gzip;q=0.9", Some("gzip")),
            ("br;q=0.001", Some("br")),
            ("Br; Q=0, *", Some("gzip")),
            ("br;q=0.5, identity", Some("")),
            ("br;q=1.001,gzip;q=0.0001", Some("")),
            ("*;q=0", None),
            ("br;q=0,gzip;q=0,identity;q=0", None),
        ] {
            let mut headers = HeaderMap::new();
            headers.insert(header::ACCEPT_ENCODING, accept.parse().unwrap());
            assert_eq!(
                negotiate(&asset, &headers).map(|v| v.0),
                expected,
                "{accept}"
            );
        }
    }
}
