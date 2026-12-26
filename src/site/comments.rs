use super::*;
use std::collections::HashMap;

fn form(ctx: &Context, post: &V) -> String {
    let input = "h-11 w-full border-b border-[var(--line-strong)] bg-transparent text-[15px] outline-none transition-colors placeholder:text-faint focus:border-[var(--fg)]";
    let hint = if ctx.settings["commentsRequireApproval"] == true {
        "评论需审核后显示。"
    } else {
        ""
    };
    let (identity, login) = if let Some(user) = &ctx.user {
        (
            format!(
                r#"<div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
<span class="eyebrow">以 <span class="text-body">{}</span> 的身份发表</span>
<input name="authorWebsite" type="url" placeholder="你的网站（选填）" aria-label="网站" class="{input} sm:w-60"></div>"#,
                user.html("name")
            ),
            String::new(),
        )
    } else {
        (
            format!(
                r#"<div class="grid grid-cols-1 gap-x-6 sm:grid-cols-3">
<input name="authorName" required maxlength="30" placeholder="昵称 *" aria-label="昵称" autocomplete="nickname" class="{input}">
<input name="authorEmail" type="email" required placeholder="邮箱 *（不公开）" aria-label="邮箱" autocomplete="email" class="{input}">
<input name="authorWebsite" type="url" placeholder="网站（选填）" aria-label="网站" autocomplete="url" class="{input}"></div>"#
            ),
            format!(
                r#"<a href="/login?from={}" class="link-line text-body">登录</a> 后不用每次填信息。"#,
                encode(&format!("/posts/{}#comments", slug(post)))
            ),
        )
    };
    format!(
        include_str!("../../templates/site/comment-form.html"),
        csrf = esc(&ctx.csrf),
        post_id = post.num("id"),
        cancel = icon("x", "size-3.5"),
        identity = identity,
        hint = hint,
        login = login,
        submit = button(true, false),
        arrow = icon(
            "arrow-right",
            "size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
        )
    )
}

fn node(item: &V, nested: bool, parent: &str, enabled: bool) -> String {
    let id = item.num("id");
    let name = item.html("authorName");
    let initial = esc(&item
        .text("authorName")
        .chars()
        .take(1)
        .collect::<String>()
        .to_uppercase());
    let tone = u16::from_str_radix(item.text("emailHash").get(..4).unwrap_or(""), 16)
        .unwrap_or_default()
        % 6
        + 1;
    let url = item.href("authorWebsite");
    let author = if url.is_empty() {
        format!("<span>{name}</span>")
    } else {
        format!(
            r#"<a href="{url}" target="_blank" rel="nofollow noopener noreferrer" class="link-line">{name}</a>"#
        )
    };
    let stamp = if item["isAuthor"] == true {
        r#"<span class="inline-grid h-[18px] place-items-center rounded-[var(--radius-ui-2xs)] bg-[var(--accent-bright)] px-1 font-serif text-[11px] leading-none text-[var(--color-paper)]">作者</span>"#
    } else {
        ""
    };
    let time = timestamp(item.text("createdAt"))
        .map(|d| d.format("%Y.%m.%d %H:%M").to_string())
        .unwrap_or_default();
    let reply = if enabled {
        format!(
            r#"<button type="button" data-reply="{id}" data-name="{name}" aria-expanded="false" class="capsule capsule--xs text-xs text-faint transition-colors hover:bg-subtle hover:text-body">{}<span>回复</span></button>"#,
            icon("corner-down-right", "size-3.5")
        )
    } else {
        String::new()
    };
    let (row, padding, avatar, size, space) = if nested {
        (
            "ml-3 border-l border-hairline pl-5 sm:ml-[1.125rem] sm:pl-7",
            "pl-11",
            "size-8 text-[13px]",
            "text-[15px]",
            "py-4",
        )
    } else {
        ("py-8", "pl-12", "size-9 text-sm", "text-base", "")
    };
    let (recipient, mt) = if parent.is_empty() {
        (String::new(), "mt-3")
    } else {
        (
            format!(
                r#"<p class="mt-3 text-xs text-faint">回复 <span class="text-body">@{}</span></p>"#,
                esc(parent)
            ),
            "mt-1.5",
        )
    };
    format!(
        r#"<li id="comment-{id}" class="{row}"><article class="{space}">
<div class="flex items-start justify-between gap-4">
<div class="flex items-center gap-3">
<span aria-hidden="true" class="grid shrink-0 place-items-center rounded-full font-serif text-white {avatar}" style="background:var(--avatar-{tone})">{initial}</span>
<div><p class="flex items-center gap-2 text-[15px] font-medium">{author}{stamp}</p>
<time datetime="{}" class="eyebrow mt-0.5 block">{time}</time></div></div>{reply}</div>
<div class="{padding}">{recipient}<p class="selectable whitespace-pre-wrap leading-[1.85] text-body {size} {mt}">{}</p></div></article>
<div data-reply-slot class="mt-5 {padding} empty:hidden"></div>"#,
        item.html("createdAt"),
        item.html("content")
    )
}

// Collapse deeper threads to one indentation level. Memoizing the root also bounds work on long reply chains.
fn threads(items: &[V], enabled: bool) -> String {
    let by_id: HashMap<_, _> = items.iter().map(|c| (c.num("id"), c)).collect();
    let mut roots: HashMap<i64, i64> = HashMap::new();
    let mut children: HashMap<i64, Vec<&V>> = HashMap::new();
    let mut path = Vec::new();
    for item in items {
        let id = item.num("id");
        let mut cursor = id;
        while !roots.contains_key(&cursor) {
            path.push(cursor);
            let parent = by_id[&cursor].num("parentId");
            if parent == 0 || !by_id.contains_key(&parent) || path.len() > items.len() {
                break;
            }
            cursor = parent;
        }
        let root = roots.get(&cursor).copied().unwrap_or(cursor);
        for entry in path.drain(..) {
            roots.insert(entry, root);
        }
        if id != root {
            children.entry(root).or_default().push(item);
        }
    }
    let mut html = String::new();
    for item in items {
        let id = item.num("id");
        if roots[&id] != id {
            continue;
        }
        html.push_str(&node(item, false, "", enabled));
        if let Some(replies) = children.get_mut(&id) {
            html.push_str(r#"<ul class="mt-4">"#);
            replies.sort_by_key(|v| v.text("createdAt"));
            for child in replies {
                let pid = child.num("parentId");
                let name = if pid == id {
                    ""
                } else {
                    by_id.get(&pid).map_or("", |p| p.text("authorName"))
                };
                html.push_str(&node(child, true, name, enabled));
                html.push_str("</li>");
            }
            html.push_str("</ul>");
        }
        html.push_str("</li>");
    }
    html
}

fn batch(ctx: &Context, key: &str, page: &V) -> String {
    let mut html = threads(
        page["items"].list(),
        ctx.settings["commentsEnabled"] == true,
    );
    let current = page.num("page").max(1);
    let remaining = page.num("totalRoots") - current * page.num("perPage").max(1);
    if remaining > 0 {
        let next = current + 1;
        let _ = write!(
            html,
            r#"<li class="pt-8 text-center" data-next-comments><a data-fragment="/fragments/comments/{key}?page={next}" href="/posts/{key}?commentsPage={next}#comments" class="capsule capsule--md border border-[var(--line-strong)] text-sm text-muted transition-colors hover:border-[var(--fg)] hover:text-body">{}加载更多（还有 {remaining} 条）</a></li>"#,
            icon("chevron-down", "size-4")
        );
    }
    html
}

pub(super) async fn for_article(
    state: &AppState,
    ctx: &Context,
    data: &V,
    query: &str,
) -> Result<String> {
    // Disabling the module removes the whole thread. Comments-disabled in the
    // site settings instead leaves approved comments readable without a form.
    if !ctx.modules.comments() {
        return Ok(String::new());
    }
    let post = &data["post"];
    let page = param(query, "commentsPage").parse::<u32>().unwrap_or(1);
    if page <= 1 {
        return Ok(render(ctx, post, &data["comments"]));
    }
    let batch =
        crate::plugins::comments::list(state, post.text("slug"), &format!("page={page}")).await?;
    Ok(render(ctx, post, &batch))
}

fn render(ctx: &Context, post: &V, page: &V) -> String {
    let key = slug(post);
    let editor = if ctx.settings["commentsEnabled"] == true {
        form(ctx, post)
    } else {
        r#"<p class="border-y border-hairline py-6 text-sm text-muted">评论功能已关闭。</p>"#
            .to_owned()
    };
    let total = page.num("total");
    let (count, tree) = if total > 0 {
        let prev = if page.num("page") > 1 {
            format!(
                r#"<a href="/posts/{key}#comments" class="link-line text-sm text-muted">返回最新评论</a>"#
            )
        } else {
            String::new()
        };
        (
            format!(r#"<sup class="ml-1.5 font-mono text-xs text-faint">{total}</sup>"#),
            format!(
                r#"{prev}<ul id="threads" class="mt-14 divide-y divide-[var(--line)] border-t border-[var(--line-strong)]">{}</ul>"#,
                batch(ctx, &key, page)
            ),
        )
    } else {
        (
            String::new(),
            r#"<p class="mt-10 font-serif text-lg text-faint">还没有评论，来留下第一句话。</p>"#
                .to_owned(),
        )
    };
    let plugin = ctx.theme.attr(r#" data-plugin="comments""#);
    format!(
        r#"<section id="comments"{plugin} class="pt-8"><header class="mb-10"><p class="eyebrow">回响 / Comments</p><h2 class="mt-3 font-serif text-3xl">{}{count}</h2></header><div id="comment-box">{editor}</div>{tree}</section>"#,
        ctx.options.comments_html()
    )
}

pub async fn more(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
    Path(key): Path<String>,
    OriginalUri(uri): OriginalUri,
) -> Result<Html<String>> {
    let page = crate::plugins::comments::list(&state, &key, uri.query().unwrap_or("")).await?;
    Ok(Html(batch(&ctx, &encode(&key), &page)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deep_replies_are_flat_and_escaped() {
        let data = json!([{"id":3,"parentId":2,"authorName":"C","content":"<script>!"},{"id":2,"parentId":1,"authorName":"A&B"},{"id":1,"authorName":"B"},{"id":4,"parentId":99}]);
        let html = threads(data.list(), true);
        assert!(html.contains("@A&amp;B") && html.contains("&lt;script&gt;!"));
        assert_eq!(html.matches("<ul").count(), 1);
        assert_eq!(html.matches("<li ").count(), 4);
    }
}
