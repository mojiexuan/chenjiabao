use super::*;
use ui::*;

fn toolbar(word_count: usize) -> String {
    let mut html = String::from(
        r#"<div class="sticky top-16 z-10 flex flex-wrap items-center gap-1.5 bg-[var(--bg)]/95 px-1 py-2 backdrop-blur-sm" role="toolbar" aria-label="Markdown 工具栏">"#,
    );
    for (cmd, label) in [
        ("bold", "加粗 (⌘B)"),
        ("italic", "斜体 (⌘I)"),
        ("H2", "二级标题"),
        ("H3", "三级标题"),
        ("quote", "引用"),
        ("code", "行内代码"),
        ("code-xml", "代码块"),
        ("list", "无序列表"),
        ("list-ordered", "有序列表"),
        ("list-checks", "任务列表"),
        ("link", "插入链接"),
        ("image", "上传图片"),
        ("table", "插入表格"),
        ("minus", "分隔线"),
        ("eye", "预览"),
    ] {
        if matches!(cmd, "H2" | "quote" | "list" | "link" | "table") {
            html += r#"<div class="mx-1 h-4 w-px bg-hairline"></div>"#;
        }
        if cmd == "eye" {
            html += &format!(
                r#"<div class="ml-auto flex items-center gap-2"><span class="text-xs text-faint" data-word-count>{word_count} 字</span>"#
            );
        }
        let svg = if matches!(cmd, "H2" | "H3") {
            format!(r#"<span class="font-serif text-xs font-semibold">{cmd}</span>"#)
        } else {
            icon(cmd, "size-3.5")
        };
        html += &format!(
            r#"<button type="button" data-cmd="{cmd}" title="{label}" aria-label="{label}"
            class="grid size-7 place-items-center rounded-full text-faint transition-colors hover:bg-subtle hover:text-body disabled:opacity-50">{svg}</button>"#
        );
    }
    html + r#"</div><input type="file" accept="image/*" data-upload="markdown" class="hidden"></div>"#
}

fn cover(url: &str, w: i64, h: i64, index: usize) -> String {
    let url = esc(url);
    let src = if url.is_empty() {
        String::new()
    } else {
        format!(r#"src="{url}""#)
    };
    format!(
        r#"<li class="flex items-center gap-3 py-2.5" data-cover data-width="{w}" data-height="{h}">
      <div class="relative aspect-[4/3] w-16 shrink-0 overflow-hidden rounded-[var(--radius-media)] bg-subtle">
        <img {src} alt="" class="size-full object-cover"></div>
      <div class="min-w-0 flex-1"><p class="flex items-center gap-2 text-xs">
        <span class="eyebrow inline-flex items-center gap-1.5 !text-accent" data-primary><span class="size-1.5 rounded-full bg-accent"></span>主封面</span>
        <span class="eyebrow" data-banner>横幅 {index:02}</span></p>
        <p class="mt-1 truncate font-mono text-xs text-faint" data-url>{url}</p></div>
      <div class="flex shrink-0 items-center gap-0.5">{}{}{}{}</div>
    </li>"#,
        action("data-move=first", "设为主封面", "star"),
        action("data-move=up", "上移", "chevron-up"),
        action("data-move=down", "下移", "chevron-down"),
        action("data-move=remove", "移除", "x")
    )
}

fn covers(v: &Value) -> String {
    let main = text(v, "coverImage");
    let extra = rows(&v["extraCovers"]);
    let count = usize::from(!main.is_empty()) + extra.len();
    let mut cards = if main.is_empty() {
        String::new()
    } else {
        cover(main, 0, 0, 0)
    };
    for (i, c) in extra.iter().enumerate() {
        cards += &cover(text(c, "url"), num(c, "width"), num(c, "height"), i + 1);
    }
    let full = if count >= 8 { "hidden" } else { "" };
    format!(
        r#"<div class="sheet" data-covers>
      <div class="mb-2 flex items-baseline justify-between gap-2"><p class="field-label !mb-0">封面</p>
        <p class="font-mono text-xs tabular-nums text-faint"><span data-count>{count}</span>/8</p></div>
      <template>{}</template><ul class="ledger mb-4 empty:hidden">{cards}</ul>
      <div data-add-controls {full}>
        <label class="dropzone h-28">{}<span class="text-xs text-muted" data-progress>{}</span>
          <input type="file" accept="image/*" data-upload="cover" multiple class="hidden"></label>
        <div class="mt-2 flex items-end gap-2">
          <input type="url" data-cover-url placeholder="或粘贴图片地址" aria-label="封面图片地址" class="field !h-9 min-w-0 flex-1 text-xs">
          <button type="button" data-add-cover class="capsule capsule--xs shrink-0 border border-[var(--line-strong)] text-xs text-muted hover:text-body">添加</button>
        </div>
      </div>
      <p class="field-hint">第一张是主封面，用在文章卡片和分享图，全部封面会作为详情页顶部的通栏背景轮播。</p>
    </div>"#,
        cover("", 0, 0, 0),
        icon("image-plus", "size-5"),
        if count > 0 {
            "再加一张"
        } else {
            "点击上传，可多选"
        }
    )
}

fn content(v: &Value) -> String {
    let mut in_word = false;
    let count = text(v, "content")
        .chars()
        .filter(|c| {
            let ascii_word = c.is_ascii_alphanumeric() || *c == '_';
            let add = ('一'..='龥').contains(c) || (ascii_word && !in_word);
            in_word = ascii_word;
            add
        })
        .count();
    format!(
        r#"<div class="min-w-0 space-y-6">
        <input name="title" required maxlength="255" value="{}" placeholder="文章标题" aria-label="标题"
            class="w-full border-0 bg-transparent font-serif text-[clamp(1.875rem,3.4vw,2.75rem)] leading-tight outline-none placeholder:text-faint">
        <div class="flex items-center gap-2 font-mono text-xs text-faint">
          <span class="shrink-0">/posts/</span>
          <input name="slug" value="{}" maxlength="191" placeholder="url-slug" aria-label="URL slug" class="field !h-8 min-w-0 flex-1 !text-xs">
          <button hidden data-slug type="button" class="link-line shrink-0 text-accent">自动生成</button>
        </div>
        <div class="ledger" data-markdown>{}
          <div class="relative grid grid-cols-1">
            <div class="relative h-[600px] overflow-auto overscroll-contain">
             <textarea name="content" aria-label="正文" placeholder="用 Markdown 写点什么…图片可以直接拖进来" class="size-full font-mono text-sm">{}</textarea>
            </div>
            <div data-preview hidden class="prose-custom selectable relative h-[600px] overflow-auto overscroll-contain border-l border-hairline p-6"></div>
          </div>
        </div>
        <details class="sheet"><summary class="eyebrow cursor-pointer select-none hover:text-body">SEO 设置</summary>
          <div class="mt-4 space-y-4">{}{}{}</div>
        </details></div>"#,
        e(v, "title"),
        e(v, "slug"),
        toolbar(count),
        e(v, "content"),
        field(v, "seoTitle", "SEO 标题（留空用文章标题）", "maxlength=255"),
        area(
            v,
            "seoDescription",
            "SEO 描述（留空用摘要，建议 120–160 字）",
            "rows=3 maxlength=500"
        ),
        picture(v, "ogImage", "社交分享图")
    )
}

fn aside(v: &Value, categories: &Value, create: bool) -> String {
    let tags = rows(&v["tags"])
        .iter()
        .map(|t| text(t, "name"))
        .collect::<Vec<_>>()
        .join(", ");
    let attrs = json!({"tagNames":tags,"publishedAt":date(text(v,"publishedAt"),"%Y-%m-%dT%H:%M")});
    let view = if !create {
        format!(
            r#"<a href="/posts/{}" {} target="_blank" rel="noopener" class="link-line inline-flex items-center gap-1 text-xs text-muted hover:text-body">查看{}</a>"#,
            e(v, "slug"),
            if v["status"] == "published" {
                ""
            } else {
                "hidden"
            },
            icon("external-link", "size-3")
        )
    } else {
        String::new()
    };
    let mut options = String::new();
    for c in rows(categories) {
        let id = num(c, "id");
        let selected = if num(v, "categoryId") == id {
            "selected"
        } else {
            ""
        };
        options += &format!(
            r#"<option value="{id}" {selected}>{}</option>"#,
            e(c, "name")
        );
    }
    let remove = if create {
        String::new()
    } else {
        btn(
            &format!(
                "type=button data-delete=posts/{} data-redirect=/admin/posts",
                num(v, "id")
            ),
            "删除文章",
            "trash-2",
            "ghost w-full",
        )
    };
    format!(
        r#"<aside class="space-y-8">
        <div class="sheet space-y-5">
          <div class="flex items-center justify-between gap-3">{}{view}</div>
          {}{}{}
        </div>
        <div class="sheet space-y-5">
          <label class="block"><span class="field-label">分类</span>
          <select name="categoryId" class="field"><option value="">未分类</option>{options}</select></label>
          {}{}
        </div>
        {}{remove}
      </aside>"#,
        btn(
            "type=submit",
            if create {
                "创建文章"
            } else {
                "保存修改"
            },
            "save",
            ""
        ),
        select(
            v,
            "status",
            "状态",
            &[("draft", "草稿"), ("published", "发布")]
        ),
        field(
            &attrs,
            "publishedAt",
            "发布时间（可定时）",
            "type=datetime-local"
        ),
        check(v, "featured", "设为精选（首页展示）"),
        field(
            &attrs,
            "tagNames",
            "标签（逗号分隔）",
            r#"maxlength="500" placeholder="Rust, 前端, 笔记""#
        ),
        area(v, "excerpt", "摘要（留空自动截取）", "rows=3 maxlength=500"),
        covers(v)
    )
}

pub async fn render(db: &PgPool, sub: &str) -> Result<(String, String)> {
    let create = sub == "new";
    let (v, categories) = if create {
        (json!({}), read::list(db, "categories").await?)
    } else {
        tokio::try_join!(
            read::detail(db, "posts", id_of(sub)?),
            read::list(db, "categories")
        )?
    };
    let (title, path, method) = if create {
        ("写文章", "posts".into(), "POST")
    } else {
        (text(&v, "title"), format!("posts/{}", num(&v, "id")), "PUT")
    };
    let html = format!(
        r#"<form id="post-form" data-api="{path}" data-method="{method}" class="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_20rem] xl:gap-14">{}{}</form>"#,
        content(&v),
        aside(&v, &categories, create)
    );
    Ok((html, title.to_string()))
}
