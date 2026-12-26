use crate::{AppState, Context, Error, Result, content, esc};
use axum::{
    Extension, Router,
    body::Bytes,
    extract::{Path, State},
    http::Uri,
    response::{IntoResponse, Response},
    routing::get,
};
use chrono::{DateTime, Utc};
use resvg::{tiny_skia, usvg};
use serde_json::{Value, json};
use std::{
    fmt::Write,
    sync::{Arc, LazyLock},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/robots.txt", get(doc))
        .route("/sitemap.xml", get(doc))
        .route("/llms.txt", get(doc))
        .route("/feed.json", get(doc))
        .route("/rss.xml", get(doc))
        .route("/og/default.png", get(default_image))
        .route("/og/posts/{slug}", get(post_image))
}
fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}
fn xml(v: &Value) -> String {
    esc(text(v))
}
fn entries(v: &Value) -> impl Iterator<Item = &Value> {
    v.as_array().into_iter().flatten()
}

async fn doc(
    State(s): State<AppState>,
    Extension(c): Extension<Context>,
    uri: Uri,
) -> Result<Response> {
    let base = &c.base;
    let (mime, body) = match uri.path() {
        "/robots.txt" => (
            "text/plain",
            format!(
                "User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: {base}/sitemap.xml\nHost: {base}\n"
            ),
        ),
        "/sitemap.xml" => ("application/xml", sitemap(&s, base).await?),
        path => {
            let posts = content::feed(&s).await?;
            match path {
                "/rss.xml" => ("application/rss+xml", rss(&c, &posts)),
                "/feed.json" => ("application/feed+json", json_feed(&c, &posts).to_string()),
                _ => ("text/plain", llms(&c, &posts)),
            }
        }
    };
    Ok((
        [
            ("content-type", format!("{mime}; charset=utf-8")),
            ("cache-control", "public,max-age=60".into()),
        ],
        body,
    )
        .into_response())
}

async fn sitemap(s: &AppState, base: &str) -> Result<String> {
    use crate::{
        kernel::Module,
        plugins::business::{Query, aggregate},
    };
    let (posts, categories, tags, albums) = tokio::try_join!(
        content::sitemap_posts(s),
        content::list(s, "categories"),
        content::list(s, "tags"),
        async { Ok(aggregate::optional(s, Module::Gallery, Query::AlbumSlugs).await) }
    )?;
    let mut body = String::from(
        r#"<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">"#,
    );
    let mut link = |path: &str, date: &str, freq: &str, priority: &str| {
        let last = if date.is_empty() {
            String::new()
        } else {
            format!("<lastmod>{}</lastmod>", esc(date))
        };
        let _ = writeln!(
            body,
            "<url><loc>{}/{}</loc>{last}<changefreq>{freq}</changefreq><priority>{priority}</priority></url>",
            esc(base),
            esc(path)
        );
    };
    for (p, f, w) in [
        ("", "daily", "1.0"),
        ("posts", "daily", "0.9"),
        ("videos", "weekly", "0.7"),
        ("projects", "monthly", "0.7"),
        ("gallery", "weekly", "0.7"),
        ("links", "monthly", "0.5"),
        ("about", "monthly", "0.6"),
    ] {
        if page_enabled(s.extensions.modules, p) {
            link(p, "", f, w);
        }
    }
    for p in posts {
        link(
            &format!("posts/{}", text(&p["slug"])),
            text(&p["date"]),
            "weekly",
            "0.8",
        );
    }
    for (name, list, score) in [("categories", categories, "0.6"), ("tags", tags, "0.5")] {
        for item in entries(&list) {
            if item["postCount"].as_i64().unwrap_or(0) > 0 {
                link(
                    &format!("{name}/{}", text(&item["slug"])),
                    "",
                    "weekly",
                    score,
                )
            }
        }
    }
    for slug in entries(&albums.unwrap_or_default()).filter_map(Value::as_str) {
        link(&format!("gallery/{slug}"), "", "weekly", "0.6");
    }
    body.push_str("</urlset>");
    Ok(body)
}
fn page_enabled(modules: crate::kernel::Modules, page: &str) -> bool {
    match page {
        "gallery" => modules.gallery(),
        "links" => modules.links(),
        _ => true,
    }
}
fn rss(c: &Context, posts: &[Value]) -> String {
    let base = esc(&c.base);
    let mut feed = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
    <channel><title>{}</title><link>{base}</link><description>{}</description><language>zh-CN</language>
    <lastBuildDate>{}</lastBuildDate><atom:link href="{base}/rss.xml" rel="self" type="application/rss+xml"/>"#,
        xml(&c.settings["siteName"]),
        xml(&c.settings["siteDescription"]),
        Utc::now().to_rfc2822()
    );
    for p in posts {
        let link = format!("{base}/posts/{}", xml(&p["slug"]));
        let date = DateTime::parse_from_rfc3339(text(&p["publishedAt"]))
            .map(|d| d.to_rfc2822())
            .unwrap_or_default();
        let _ = write!(
            feed,
            r#"<item><title>{}</title><link>{link}</link><guid isPermaLink="true">{link}</guid><pubDate>{date}</pubDate><description>{}</description>"#,
            xml(&p["title"]),
            xml(&p["excerpt"])
        );
        if !p["category"].is_null() {
            let _ = write!(feed, "<category>{}</category>", xml(&p["category"]["name"]));
        }
        feed.push_str("</item>");
    }
    feed.push_str("</channel></rss>");
    feed
}
fn author(c: &Context) -> &str {
    let a = text(&c.settings["authorName"]);
    if a.is_empty() {
        text(&c.settings["siteName"])
    } else {
        a
    }
}
fn json_feed(c: &Context, posts: &[Value]) -> Value {
    let items:Vec<_>=posts.iter().map(|p|{
        let url=format!("{}/posts/{}",c.base,text(&p["slug"]));
        let mut item=json!({"id":url,"url":url,"title":p["title"],"date_published":p["publishedAt"],
         "content_text":text(&p["excerpt"]),"summary":text(&p["excerpt"])});
        if !p["coverImage"].is_null(){item["image"]=p["coverImage"].clone()}
        if !p["category"].is_null(){item["tags"]=json!([p["category"]["name"]]);}
        item
    }).collect();
    json!({"version":"https://jsonfeed.org/version/1.1","title":c.settings["siteName"],
        "home_page_url":c.base,"feed_url":format!("{}/feed.json",c.base),"description":c.settings["siteDescription"],
        "language":"zh-CN","authors":[{"name":author(c),"url":c.base}],"items":items})
}
fn llms(c: &Context, posts: &[Value]) -> String {
    let base = &c.base;
    let mut body = format!(
        "# {}\n\n> {}\n\n站点：{base}\n作者：{}\n语言：zh-CN\n\n## 页面\n",
        text(&c.settings["siteName"]),
        text(&c.settings["siteDescription"]),
        author(c)
    );
    for (label, url) in [
        ("关于", "about"),
        ("文章", "posts"),
        ("项目", "projects"),
        ("视频", "videos"),
        ("影像", "gallery"),
        ("友链", "links"),
    ] {
        if page_enabled(c.modules, url) {
            let _ = writeln!(body, "- [{label}]({base}/{url})");
        }
    }
    body.push_str("\n## 最近文章\n");
    if posts.is_empty() {
        body.push_str("（暂无文章）\n")
    }
    for p in posts {
        let _ = writeln!(
            body,
            "- [{}]({base}/posts/{}) {}（{}）",
            text(&p["title"]),
            text(&p["slug"]),
            text(&p["excerpt"]),
            text(&p["publishedAt"]).get(..10).unwrap_or("")
        );
    }
    let _ = writeln!(
        body,
        "\n## 订阅\n- [RSS]({base}/rss.xml)\n- [JSON Feed]({base}/feed.json)"
    );
    body
}

async fn default_image(
    State(s): State<AppState>,
    Extension(c): Extension<Context>,
) -> Result<Response> {
    image(
        &s,
        &c,
        text(&c.settings["siteDescription"]),
        &format!("{}    ·    个人站点", author(&c)),
    )
    .await
}
async fn post_image(
    State(s): State<AppState>,
    Extension(c): Extension<Context>,
    Path(slug): Path<String>,
) -> Result<Response> {
    let post = content::og_meta(&s, slug.strip_suffix(".png").unwrap_or(&slug)).await?;
    let caption = format!(
        "{}    ·    {}    ·    约 {} 分钟读完",
        text(&post["category"]),
        text(&post["date"]).get(..10).unwrap_or(""),
        post["readingTime"]
    );
    image(
        &s,
        &c,
        text(&post["title"]),
        caption.trim_matches([' ', '·']),
    )
    .await
}
async fn image(s: &AppState, c: &Context, title: &str, meta: &str) -> Result<Response> {
    let site = text(&c.settings["siteName"]).to_owned();
    let key = format!("{site:?}:{title:?}:{meta:?}");
    let png =
        s.og.try_get_with(key, async {
            let title = title.to_owned();
            let meta = meta.to_owned();
            let permit = s
                .cpu
                .clone()
                .acquire_owned()
                .await
                .map_err(|_| Error::internal())?;
            tokio::task::spawn_blocking(move || {
                let _permit = permit;
                make_png(&site, &title, &meta)
            })
            .await
            .map_err(|_| Error::internal())?
        })
        .await
        .map_err(|x: Arc<Error>| (*x).clone())?;
    Ok((
        [
            ("content-type", "image/png"),
            ("cache-control", "public,max-age=3600"),
        ],
        png,
    )
        .into_response())
}

static FONTS: LazyLock<usvg::Options<'static>> = LazyLock::new(|| {
    let mut options = usvg::Options::default();
    for data in [
        include_bytes!(concat!(env!("OUT_DIR"), "/Regular.ttf")).as_slice(),
        include_bytes!(concat!(env!("OUT_DIR"), "/Bold.ttf")).as_slice(),
    ] {
        options.fontdb_mut().load_font_data(data.to_vec());
    }
    options
});
fn make_png(site: &str, title: &str, meta: &str) -> Result<Bytes> {
    let family = FONTS
        .fontdb
        .faces()
        .next()
        .and_then(|f| f.families.first())
        .map(|x| x.0.as_str())
        .ok_or_else(Error::internal)?;
    let (size, cols) = if title.chars().count() > 28 {
        (58, 17)
    } else {
        (72, 14)
    };
    let letters: Vec<_> = title.chars().collect();
    let mut lines = String::new();
    for (i, line) in letters.chunks(cols).take(3).enumerate() {
        let mut phrase = line.iter().collect::<String>();
        if i == 2 && letters.len() > cols * 3 {
            phrase.pop();
            phrase.push('…');
        }
        let _ = write!(
            lines,
            r#"<text x="80" y="{}" font-weight="700" font-size="{size}">{}</text>"#,
            265 + i * 85,
            esc(&phrase)
        );
    }
    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="{}" fill="#191919">
      <rect width="1200" height="630" fill="#FAF9F5"/>
      <rect x="80" y="64" width="54" height="54" rx="12" fill="#D97757"/>
      <text x="93" y="101" fill="#fff" font-size="26" font-weight="700">{}</text>
      <text x="151" y="101" font-size="26">{}</text>{lines}
      <path d="M80 504H1120" stroke="#E5E2D9"/><text x="80" y="561" font-size="24" fill="#6C6C6C">{}</text></svg>"##,
        esc(family),
        esc(&site.chars().take(1).collect::<String>()),
        esc(site),
        esc(meta)
    );
    let tree = usvg::Tree::from_str(&svg, &FONTS).map_err(|_| Error::internal())?;
    let mut pix = tiny_skia::Pixmap::new(1200, 630).ok_or_else(Error::internal)?;
    resvg::render(&tree, tiny_skia::Transform::identity(), &mut pix.as_mut());
    Ok(Bytes::from(
        pix.encode_png().map_err(|_| Error::internal())?,
    ))
}
#[cfg(test)]
mod tests {
    #[test]
    fn chinese_share_card() {
        let data = super::make_png("码界轩", "测试标题", "测试").unwrap();
        assert!(data.starts_with(b"\x89PNG"));
        assert!(data.len() > 8000)
    }
}
