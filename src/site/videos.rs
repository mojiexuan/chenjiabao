use super::*;
use regex::Regex;
use std::sync::LazyLock;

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

pub(super) async fn index(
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
