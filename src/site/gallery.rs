use super::*;

pub async fn index(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<axum::Json<V>> {
    let data = crate::plugins::gallery::index(&state).await?;
    let albums = data["albums"].list();
    let photos = data["photos"].list();
    let desc = ctx.options.gallery_intro();
    let mut body = page_header("Gallery", "影像", desc, "");
    body.push_str("<div");
    body.push_str(ctx.theme.attr(r#" data-plugin="gallery""#));
    body.push_str(r#" class="container-page space-y-28 pt-10 md:space-y-36">"#);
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
        .listing(body))
}

pub async fn album(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
    Path(key): Path<String>,
) -> Result<Response> {
    let path = format!("/gallery/{}", encode(&key));
    let a = crate::plugins::gallery::album(&state, &key).await?;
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
    let plugin = ctx.theme.attr(r#" data-plugin="gallery""#);
    let body = format!(
        r#"<div class="container-page pt-10 md:pt-14"><a href="/gallery" class="group inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-faint transition-colors hover:text-body">{}影像 / Gallery</a></div>{heading}<div{plugin} class="container-page pt-10">{grid}</div>"#,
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
