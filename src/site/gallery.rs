use super::*;
use regex::Regex;
use std::sync::LazyLock;

pub async fn index(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Response> {
    let data = content::get(&state, &ctx, "/api/gallery", "").await?;
    let albums = data["albums"].list();
    let photos = data["photos"].list();
    let desc = "一些光影，一些日常。点开看大图，方向键可以翻页。";
    let mut body = page_header("Gallery", "影像", desc, "");
    body.push_str(r#"<div class="container-page space-y-28 pt-10 md:space-y-36">"#);
    if !albums.is_empty() {
        let _ = write!(
            body,
            r#"<section>{}<div class="grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3 lg:gap-x-10">"#,
            section(1, "Albums", "相册", "", "")
        );
        for (i, a) in albums.iter().enumerate() {
            let cover = image(
                a.text("coverImage"),
                a.text("title"),
                "size-full object-cover transition-transform duration-[1200ms] ease-[var(--ease-out-expo)] group-hover:scale-[1.035]",
                "(min-width:1024px) 33vw, (min-width:640px) 50vw, 100vw",
                i < 3,
            );
            let _ = write!(
                body,
                r#"<a data-reveal href="/gallery/{}" class="group block"><span class="relative block overflow-hidden rounded-[var(--radius-media)] bg-subtle aspect-[4/3]">{cover}</span>
<span class="mt-5 flex items-baseline justify-between gap-4"><span class="font-serif text-[1.375rem] leading-snug"><span class="link-line">{}</span></span>
<span class="eyebrow shrink-0 tabular-nums">{:02} · {} 张</span></span></a>"#,
                slug(a),
                a.html("title"),
                i + 1,
                a.num("photoCount")
            );
        }
        body.push_str("</div></section>");
    }
    if !photos.is_empty() {
        let _ = write!(
            body,
            "<section>{}{}</section>",
            section(
                if albums.is_empty() { 1 } else { 2 },
                "Recent",
                "最近拍的",
                "",
                ""
            ),
            photo_grid(photos)
        );
    } else if albums.is_empty() {
        body.push_str(&empty("image", "还没有照片", "相机还在充电。"));
    }
    body.push_str("</div>");
    let list=albums.iter().enumerate().map(|(i,a)|json!({"@type":"ListItem","position":i+1,"name":a["title"],"url":format!("{}/gallery/{}",ctx.base,slug(a))})).collect::<Vec<_>>();
    Ok(Page::new(&ctx, "/gallery", "影像", desc)
        .schema(json!({"@context":"https://schema.org","@type":"ItemList","itemListElement":list}))
        .render(&body))
}

pub async fn album(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
    Path(key): Path<String>,
) -> Result<Response> {
    let path = format!("/gallery/{}", encode(&key));
    let a = content::get(&state, &ctx, &format!("/api{path}"), "").await?;
    if a.is_null() {
        return Err(Error::not_found());
    }
    let photos = a["photos"].list();
    let title = a.text("title");
    let desc = a.text("description");
    let heading = page_header("Album", title, desc, &format!("{} 张照片", photos.len())).replacen(
        "pt-14 md:pb-16 md:pt-24",
        "pt-8 md:pb-16 md:pt-12",
        1,
    );
    let grid = if photos.is_empty() {
        empty("image", "这个相册还是空的", "")
    } else {
        photo_grid(photos)
    };
    let body = format!(
        r#"<div class="container-page pt-10 md:pt-14"><a href="/gallery" class="group inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-faint transition-colors hover:text-body">{}影像 / Gallery</a></div>{heading}<div class="container-page pt-10">{grid}</div>"#,
        icon(
            "arrow-left",
            "size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-x-1"
        )
    );
    let imgs=photos.iter().map(|p|json!({"@type":"ImageObject","contentUrl":seo::absolute(&ctx.base,p.text("url")),"caption":p["caption"]})).collect::<Vec<_>>();
    Ok(Page::new(&ctx,&path,title,desc).image(a.text("coverImage")).schema(json!({"@context":"https://schema.org","@type":"ImageGallery","name":title,"description":desc,"image":imgs})).render(&body))
}

fn photo_grid(photos: &[V]) -> String {
    let mut grid = String::from(
        r#"<div class="columns-2 gap-3 md:columns-3 md:gap-5 [&>*]:mb-3 md:[&>*]:mb-5">"#,
    );
    for (i, p) in photos.iter().enumerate() {
        let caption = p.text("caption");
        let text = if_text(
            caption,
            "absolute inset-x-0 bottom-0 translate-y-2 p-4 text-left text-sm text-white opacity-0 transition-all duration-500 group-hover:translate-y-0 group-hover:opacity-100",
        );
        let ratio = if p.num("width") > 0 && p.num("height") > 0 {
            format!(
                r#"style="aspect-ratio:{}/{}""#,
                p.num("width"),
                p.num("height")
            )
        } else {
            String::new()
        };
        let alt = format!("照片 {}", i + 1);
        let photo = image(
            p.text("url"),
            p.fallback("caption", &alt),
            "h-auto w-full transition-transform duration-[1200ms] ease-[var(--ease-out-expo)] group-hover:scale-[1.035]",
            "(min-width:768px) 33vw, 50vw",
            i < 3,
        );
        let _ = write!(
            grid,
            r#"<a data-reveal data-photo="{}" data-location="{}" href="{}" {ratio} class="group relative block w-full cursor-zoom-in break-inside-avoid overflow-hidden rounded-[var(--radius-media)] bg-subtle">{photo}<span class="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100"></span>{text}</a>"#,
            p.html("caption"),
            p.html("location"),
            p.href("url")
        );
    }
    grid.push_str(r#"</div><dialog id="lightbox" aria-label="图片查看器" class="site-dialog fixed inset-0 m-0 size-full max-h-none max-w-none items-center justify-center bg-black/92 backdrop-blur-sm open:flex">"#);
    for (name, position, label) in [
        ("x", "right-4 top-4", "关闭"),
        ("chevron-left", "left-3 md:left-6", "上一张"),
        ("chevron-right", "right-3 md:right-6", "下一张"),
    ] {
        let trigger = match name {
            "x" => "data-close",
            _ if photos.len() < 2 => break,
            "chevron-left" => r#"data-slide="-1""#,
            _ => r#"data-slide="1""#,
        };
        let _ = write!(
            grid,
            r#"<button type="button" {trigger} aria-label="{label}" class="absolute {position} z-10 grid size-11 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20">{}</button>"#,
            icon(name, if name == "x" { "size-5" } else { "size-6" })
        );
    }
    grid.push_str(r#"<figure class="flex max-h-[92dvh] max-w-[92vw] flex-col items-center gap-4"><img alt="" class="max-h-[80dvh] w-auto rounded-[var(--radius-media)] object-contain">
<figcaption class="flex flex-wrap items-center justify-center gap-3 text-center text-sm text-white/70" aria-live="polite"><span></span><span class="text-white/45"></span><span class="tabular-nums text-white/45"></span></figcaption></figure></dialog>"#);
    grid
}

fn embed(provider: &str, url: &str) -> String {
    static BILI: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(BV[a-zA-Z0-9]{10})|(?i:av|aid=)([0-9]+)").unwrap());
    static YT: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?:youtube\.com/(?:watch\?v=|embed/|shorts/)|youtu\.be/|^)([A-Za-z0-9_-]{11})")
            .unwrap()
    });
    match provider{
        "self"=>external(url),
        "bilibili"=>BILI.captures(url).map(|c|{
            let param=if let Some(id)=c.get(1){format!("bvid={}",id.as_str())}else{format!("aid={}",&c[2])};
            format!("https://player.bilibili.com/player.html?{param}&amp;autoplay=1&amp;high_quality=1&amp;danmaku=0")
        }).unwrap_or_default(),
        "youtube"=>YT.captures(url).map(|c|format!("https://www.youtube-nocookie.com/embed/{}?autoplay=1&amp;rel=0",&c[1])).unwrap_or_default(),
        _=>String::new()
    }
}

fn video_card(v: &V, priority: bool) -> String {
    let title = v.html("title");
    let src = embed(v.text("provider"), v.text("videoUrl"));
    let kind = match v.text("provider") {
        "bilibili" => "哔哩哔哩",
        "youtube" => "YouTube",
        _ => "自托管",
    };
    let player = if v.text("provider") == "self" {
        format!(
            r#"<video data-src="{src}" controls playsinline preload="none" class="size-full object-contain" hidden></video>"#
        )
    } else {
        format!(
            r#"<iframe data-src="{src}" title="{title}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" class="size-full border-0" hidden></iframe>"#
        )
    };
    let seconds = v.num("duration");
    let time = if seconds > 0 {
        format!("{}:{:02}", seconds / 60, seconds % 60)
    } else {
        String::new()
    };
    let cover = image(
        v.text("thumbnail"),
        v.text("title"),
        "size-full object-cover transition-transform duration-700 group-hover:scale-[1.035]",
        "(min-width:768px) 50vw, 100vw",
        priority,
    );
    format!(
        r#"<article class="group flex h-full flex-col" data-reveal>
<div class="relative aspect-video overflow-hidden rounded-[var(--radius-media)] bg-[var(--surface-ink)]">{player}
<a data-play href="{src}" aria-label="播放：{title}" class="absolute inset-0 size-full">{cover}
<span class="absolute inset-0 bg-black/15 transition-colors duration-500 group-hover:bg-black/30"></span>
<span class="absolute bottom-5 left-5 flex items-center gap-3"><span class="grid size-14 place-items-center rounded-full bg-[var(--color-paper)] text-[var(--color-slate-ink)] transition-[background-color,color,transform] duration-500 ease-[var(--ease-out-expo)] group-hover:scale-105 group-hover:bg-[var(--accent-bright)] group-hover:text-white">{}</span><span class="font-mono text-xs tabular-nums tracking-[0.1em] text-white/90">{time}</span></span></a></div>
<div class="flex flex-1 flex-col pt-5"><p class="eyebrow">{kind}</p><h3 class="mt-3 truncate font-serif text-[1.375rem] leading-snug"><span class="link-line">{title}</span></h3><p class="mt-3 line-clamp-2 min-h-[2lh] text-[15px] leading-relaxed text-muted">{}</p></div></article>"#,
        icon("play", "size-5 translate-x-px"),
        v.html("description")
    )
}

pub async fn videos(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Response> {
    let data = content::get(&state, &ctx, "/api/videos", "").await?;
    let items = data.list();
    let count = if items.is_empty() {
        String::new()
    } else {
        format!("共 {} 部", items.len())
    };
    let mut body = page_header(
        "Video",
        "视频",
        "记录过程，也记录结果。有教程，也有随手拍。",
        &count,
    );
    body.push_str(r#"<div class="container-page pt-10">"#);
    if items.is_empty() {
        body.push_str(&empty("video", "还没有视频", "正在剪，别急。"));
    } else {
        body.push_str(r#"<div class="grid grid-cols-1 gap-x-10 gap-y-16 md:grid-cols-2">"#);
        for (i, v) in items.iter().enumerate() {
            body.push_str(&video_card(v, i < 2));
        }
        body.push_str("</div>");
    }
    body.push_str("</div>");
    let list=items.iter().enumerate().map(|(i,v)|json!({"@type":"ListItem","position":i+1,"item":{"@type":"VideoObject","name":v["title"],"description":v["description"],"thumbnailUrl":v["thumbnail"],"uploadDate":v["publishedAt"],"embedUrl":v["videoUrl"],"publisher":{"@type":"Person","name":ctx.settings["siteName"]}}})).collect::<Vec<_>>();
    Ok(Page::new(
        &ctx,
        "/videos",
        "视频",
        "记录过程，也记录结果。这里是我拍的和剪的。",
    )
    .schema(json!({"@context":"https://schema.org","@type":"ItemList","itemListElement":list}))
    .render(&body))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn provider_urls_are_rebuilt_from_ids() {
        assert!(
            embed("bilibili", "https://www.bilibili.com/video/BV1234567890/")
                .contains("bvid=BV1234567890")
        );
        assert!(
            embed("youtube", "https://youtu.be/12345678901?t=2").contains("embed/12345678901?")
        );
        assert!(embed("self", "javascript:alert(1)").is_empty());
    }
}
