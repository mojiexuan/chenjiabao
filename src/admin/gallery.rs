use super::*;
use ui::*;

const GRID: &str = "grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3";

fn upload(album: Option<i32>) -> String {
    let (kind, accept, label) = if let Some(id) = album {
        (format!("albums/{id}/photos"), "image/*", "批量上传")
    } else {
        (
            "media".to_owned(),
            "image/*,video/mp4,video/webm",
            "上传文件",
        )
    };
    format!(
        r#"<label class="adm-button capsule cursor-pointer font-medium transition-colors active:scale-[0.97]">
          {}<span data-progress>{label}</span>
          <input data-upload="{kind}" type="file" multiple accept="{accept}" class="sr-only">
        </label>"#,
        icon16("upload")
    )
}

pub fn albums(items: &Value) -> String {
    let mut body = heading(
        "内容",
        "相册管理",
        "先建相册，再进去批量上传照片",
        &btn("data-reveal=edit", "新建相册", "plus", ""),
    );
    body += &forms::panel("albums", None, "新建相册");
    if rows(items).is_empty() {
        return body + r#"<div class="ledger-empty">还没有相册</div>"#;
    }
    body += &format!(r#"<div class="{GRID}">"#);
    for a in rows(items) {
        let id = num(a, "id");
        let cover = if text(a, "coverImage").is_empty() {
            format!(
                r#"<div class="grid size-full place-items-center">{}</div>"#,
                icon("image", "size-7 text-faint")
            )
        } else {
            format!(
                r#"<img src="{}" alt="" loading="lazy" class="size-full object-cover transition-transform duration-700 ease-[var(--ease-out-expo)] group-hover:scale-[1.03]">"#,
                e(a, "coverImage")
            )
        };
        body += &format!(
            r#"<div class="group">
          <a href="/admin/albums/{id}" class="block" tabindex="-1" aria-hidden="true">
          <div class="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-media)] bg-subtle">{cover}</div></a>
          <div class="flex items-center gap-3 pt-4"><div class="min-w-0 flex-1">
          <a href="/admin/albums/{id}" class="block truncate font-serif text-lg transition-colors hover:text-accent">{}</a>
          <p class="mt-1.5 flex items-center gap-4 font-mono text-xs text-faint"><span class="tabular-nums">{} 张</span>{}</p></div>
          {}</div></div>"#,
            e(a, "title"),
            num(a, "photoCount"),
            status(if a["visible"] == true {
                "visible"
            } else {
                "hidden"
            }),
            delete("albums", id)
        );
    }
    body + "</div>"
}

fn thumbnail(item: &Value, media: bool) -> String {
    let shape = if media {
        "aspect-square"
    } else {
        "aspect-[4/3]"
    };
    let url = e(item, "url");
    let image = if !media || text(item, "mimeType").starts_with("image/") {
        format!(r#"<img src="{url}" alt="" loading="lazy" class="size-full object-cover">"#)
    } else {
        format!(
            r#"<div class="grid size-full place-items-center">{}</div>"#,
            icon("file-video", "size-8 text-faint")
        )
    };
    let copy = if media {
        action(&format!(r#"data-copy="{url}""#), "复制地址", "copy")
    } else {
        String::new()
    };
    format!(
        r#"<div class="relative {shape} overflow-hidden rounded-[var(--radius-media)] bg-subtle">{image}
      <div class="adm-overlay absolute right-2 top-2 flex gap-1.5 transition-opacity duration-300 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
      {copy}{}</div></div>"#,
        delete(if media { "media" } else { "photos" }, num(item, "id"))
    )
}

pub async fn album(db: &PgPool, id: i32) -> Result<(String, String)> {
    let a = read::detail(db, "albums", id).await?;
    let photos = rows(&a["photos"]);
    let title = text(&a, "title");
    let mut body = format!(
        r#"<a href="/admin/albums" class="group mb-6 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-body">{}返回相册列表</a>
      {}<details class="panel mb-10">
       <summary class="eyebrow cursor-pointer select-none hover:text-body">相册设置</summary>
       <form data-api="albums/{id}" data-method="PUT" class="mt-6 space-y-6">{}{}</form></details>"#,
        icon(
            "arrow-left",
            "size-4 transition-transform group-hover:-translate-x-1"
        ),
        heading(
            "内容",
            title,
            &format!("{} 张照片", photos.len()),
            &upload(Some(id))
        ),
        forms::fields("albums", &a),
        btn("type=submit", "保存设置", "save", "sm")
    );
    if photos.is_empty() {
        body += r#"<div class="ledger-empty">还没有照片，点右上角批量上传</div>"#;
    } else {
        body += &format!(r#"<ul class="{GRID}">"#);
        for p in photos {
            body += &format!(
                r#"<li class="group">{}
              <form class="space-y-1 pt-3" data-api="photos/{}" data-method="PATCH" data-autosave>
              <input name="caption" value="{}" maxlength="300" placeholder="照片说明" aria-label="照片说明" class="field !h-8 text-xs">
              <input name="location" value="{}" maxlength="120" placeholder="拍摄地点" aria-label="拍摄地点" class="field !h-8 text-xs">
              <p class="pt-1 font-mono text-xs text-faint">{} × {}</p></form></li>"#,
                thumbnail(p, false),
                num(p, "id"),
                e(p, "caption"),
                e(p, "location"),
                num(p, "width"),
                num(p, "height")
            );
        }
        body += "</ul>";
    }
    Ok((body, title.to_string()))
}

fn bytes(n: i64) -> String {
    if n < 1024 {
        format!("{n} B")
    } else if n < 1024 * 1024 {
        format!("{:.1} KB", n as f64 / 1024.)
    } else {
        format!("{:.1} MB", n as f64 / 1048576.)
    }
}

pub async fn media(db: &PgPool, q: &Params, modules: Modules) -> Result<String> {
    let mut query = q.clone();
    query.insert("limit".into(), "48".into());
    let (page, limit) = read::paging("media", &query)?;
    let data = read::paged(db, "media", &query, modules).await?;
    let total = num(&data, "total");
    let mut body = heading(
        "内容",
        "媒体库",
        &format!("共 {total} 个文件"),
        &upload(None),
    );
    if total == 0 {
        return Ok(body + r#"<div class="ledger-empty">还没有文件</div>"#);
    }
    body += r#"<ul class="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">"#;
    for m in rows(&data["items"]) {
        let dims = if num(m, "width") > 0 && num(m, "height") > 0 {
            format!(
                r#"<span class="meta-sep ml-3">{}×{}</span>"#,
                num(m, "width"),
                num(m, "height")
            )
        } else {
            String::new()
        };
        let name = e(m, "filename");
        body += &format!(
            r#"<li class="group">{}
          <div class="pt-3"><p class="truncate text-sm" title="{name}">{name}</p>
          <p class="mt-1 font-mono text-xs text-faint">{}{dims}</p></div></li>"#,
            thumbnail(m, true),
            bytes(num(m, "size"))
        );
    }
    Ok(body + "</ul>" + &pagination(q, total, page, limit))
}
