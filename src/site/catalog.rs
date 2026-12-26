use super::*;

pub async fn posts(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
    OriginalUri(uri): OriginalUri,
) -> Result<Response> {
    let path = uri.path();
    let query = uri.query().unwrap_or_default();
    let term = param(query, "q");
    let page = param(query, "page");
    let page = if page.is_empty() {
        1
    } else {
        page.parse::<i64>()
            .ok()
            .filter(|n| (1..=10000).contains(n))
            .ok_or_else(|| Error::bad_request("页码不合法"))?
    };
    let raw_key = path
        .rsplit_once('/')
        .filter(|(before, _)| !before.is_empty())
        .map(|(_, s)| s)
        .unwrap_or_default();
    let decoded = percent_encoding::percent_decode_str(raw_key)
        .decode_utf8()
        .map_err(|_| Error::bad_request("链接不正确"))?;
    let canonical_key = encode(&decoded);
    let active = canonical_key.as_str();
    let tags = path.starts_with("/tags/");
    let mut options = format!("page={page}");
    if !active.is_empty() {
        let key = if tags { "tag" } else { "category" };
        let _ = write!(options, "&{key}={active}");
    }
    if !term.is_empty() {
        let _ = write!(options, "&q={}", encode(&term));
    }
    let (taxonomy, articles) = tokio::join!(
        content::get(&state, &ctx, "/api/taxonomy", ""),
        content::get(&state, &ctx, "/api/posts", &options),
    );
    let articles = articles?;
    let taxonomy = if active.is_empty() {
        taxonomy.unwrap_or_default()
    } else {
        taxonomy?
    };
    hot::render(
        &state,
        &ctx,
        &uri,
        &[&articles, &taxonomy],
        hot::Blocks::default(),
        |ctx, _| {
            let groups = taxonomy[if tags { "tags" } else { "categories" }].list();
            let mut title = String::from("文章");
            let mut desc = String::from("技术笔记、项目复盘，以及一些还没想透的念头。");
            let mut eyebrow = "Writing";
            let mut missing = "没有找到文章";
            let mut hint = if term.is_empty() {
                "第一篇还在酝酿中。"
            } else {
                "换个关键词试试？"
            };
            if !active.is_empty() {
                let item = groups
                    .iter()
                    .find(|v| slug(v) == active)
                    .ok_or_else(Error::not_found)?;
                title = item.text("name").to_owned();
                desc = item.text("description").to_owned();
                hint = "";
                if tags {
                    title.insert(0, '#');
                    eyebrow = "Tag";
                    missing = "这个标签下还没有文章";
                } else {
                    eyebrow = "Category";
                    missing = "这个分类下还没有文章";
                }
            }
            let total = articles.num("total");
            let mut html = page_header(eyebrow, &title, &desc, &format!("共 {total} 篇"));
            html.push_str(r#"<div class="container-page pt-10" id="post-catalog">"#);
            html += &filters(groups, tags, active, &term);
            if !term.is_empty() {
                let _ = write!(
                    html,
                    r#"<p class="eyebrow -mt-8 mb-10">「{}」· 找到 <span class="text-accent">{total}</span> 篇</p>"#,
                    esc(&term)
                );
            }
            let items = articles["items"].list();
            if items.is_empty() {
                html += &empty("feather", missing, hint);
            } else {
                html += &cards::grid(items, |item, priority| {
                    cards::post(item, priority, false, false)
                });
            }
            html += &pagination(path, &term, page, articles.num("totalPages"));
            html.push_str("</div>");
            if tags {
                desc = format!("所有带「{}」标签的文章。", title.trim_start_matches('#'));
            } else if !active.is_empty() {
                if desc.is_empty() {
                    desc = format!("「{title}」分类下的全部文章。");
                }
                title += " · 分类";
            } else {
                desc = "技术笔记、项目复盘和一些零散的想法。".to_string();
            }
            if !term.is_empty() {
                title = format!("搜索「{term}」");
            }
            let mut view = Page::new(ctx, path, title, &desc);
            view.page = page;
            view.noindex = !term.is_empty() || (!active.is_empty() && total == 0);
            view.html(&html)
        },
    )
}

fn link(path: &str, active: bool, label: &str) -> String {
    let (attr, class) = if active {
        (r#"aria-current="page""#, "bg-[var(--fg)] text-[var(--bg)]")
    } else {
        ("", "text-muted hover:bg-subtle hover:text-body")
    };
    format!(
        r#"<a href="{path}" {attr} class="capsule capsule--sm text-sm transition-colors duration-300 {class}">{label}</a>"#
    )
}

fn filters(items: &[V], tags: bool, active: &str, q: &str) -> String {
    let mut out = if tags {
        String::from(
            r#"<nav aria-label="全部标签" class="-mx-1 mb-14 flex flex-wrap gap-1.5 border-b border-hairline pb-6">"#,
        )
    } else {
        format!(
            r#"<div class="mb-14 flex flex-col gap-6 border-b border-hairline pb-6 md:flex-row md:items-center md:justify-between"><nav aria-label="按分类筛选" class="-mx-1 flex flex-wrap gap-1.5">{}"#,
            link("/posts", active.is_empty(), "全部")
        )
    };
    for item in items {
        let key = slug(item);
        let (dir, prefix) = if tags {
            (
                "tags",
                String::from(r#"<span class="mr-0.5 opacity-50">#</span>"#),
            )
        } else {
            ("categories", dot(item))
        };
        let text = format!(
            r#"{prefix}{}<sup class="font-mono text-[10px] opacity-60">{}</sup>"#,
            item.html("name"),
            item.num("postCount")
        );
        out += &link(&format!("/{dir}/{key}"), active == key, &text);
    }
    out.push_str("</nav>");
    if !tags {
        let _ = write!(
            out,
            r#"<form role="search" id="post-filter" class="group relative flex w-full items-center md:w-72">
<button type="submit" aria-label="执行搜索" class="absolute left-0 text-faint transition-colors group-focus-within:text-body">{}</button>
<input id="search" name="q" type="search" maxlength="100" value="{}" placeholder="搜索标题或摘要" aria-label="搜索文章" class="h-10 w-full border-b border-[var(--line-strong)] bg-transparent pl-7 pr-8 text-sm outline-none transition-colors placeholder:text-faint focus:border-[var(--fg)] [&::-webkit-search-cancel-button]:hidden">
<button type="button" data-clear-search aria-label="清空搜索" class="absolute right-0 grid size-7 place-items-center rounded-full text-faint transition-colors hover:bg-subtle hover:text-body">{}</button></form></div>"#,
            icon("search", "size-4"),
            esc(q),
            icon("x", "size-3.5")
        );
    }
    out
}

fn pagination(path: &str, q: &str, page: i64, total: i64) -> String {
    if total <= 1 {
        return String::new();
    }
    let href = |p: i64| {
        let mut parts = Vec::new();
        if !q.is_empty() {
            parts.push(format!("q={}", encode(q)));
        }
        if p > 1 {
            parts.push(format!("page={p}"));
        }
        if parts.is_empty() {
            esc(path)
        } else {
            format!("{}?{}", esc(path), parts.join("&amp;"))
        }
    };
    let step = "capsule capsule--md group text-sm transition-colors hover:bg-subtle";
    let mut out = String::from(
        r#"<nav aria-label="分页" class="mt-20 grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-t border-hairline pt-6"><div>"#,
    );
    if page > 1 {
        let _ = write!(
            out,
            r#"<a rel="prev" href="{}" class="{step}">{}<span class="max-sm:sr-only">上一页</span></a>"#,
            href(page - 1),
            icon(
                "arrow-left",
                "size-4 transition-transform duration-500 group-hover:-translate-x-1"
            )
        );
    }
    out.push_str(r#"</div><ol class="flex items-center gap-1">"#);
    let mut pages = vec![1];
    if total <= 7 {
        pages.extend(2..total);
    } else {
        pages.extend((page - 1).max(2)..=(page + 1).min(total - 1));
    }
    pages.push(total);
    let mut prev = 0;
    for p in pages {
        if p - prev > 1 {
            out.push_str(r#"<li class="px-1.5 font-mono text-xs text-faint">…</li>"#);
        }
        let (active, tone) = if p == page {
            (r#"aria-current="page""#, "bg-[var(--fg)] text-[var(--bg)]")
        } else {
            ("", "text-muted hover:bg-subtle hover:text-body")
        };
        let _ = write!(
            out,
            r#"<li><a href="{}" {active} class="grid size-10 place-items-center rounded-full font-mono text-[13px] tabular-nums transition-colors {tone}">{p:02}</a></li>"#,
            href(p)
        );
        prev = p;
    }
    out.push_str(r#"</ol><div class="flex justify-end">"#);
    if page < total {
        let _ = write!(
            out,
            r#"<a rel="next" href="{}" class="{step}"><span class="max-sm:sr-only">下一页</span>{}</a>"#,
            href(page + 1),
            icon(
                "arrow-right",
                "size-4 transition-transform duration-500 group-hover:translate-x-1"
            )
        );
    }
    out.push_str("</div></nav>");
    out
}
