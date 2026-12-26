use super::*;
use ui::*;

pub async fn render(
    s: &AppState,
    kind: &str,
    q: &Params,
    me: i64,
    modules: Modules,
) -> Result<String> {
    let mut query = q.clone();
    let comments = kind == "comments";
    if comments {
        query.insert("limit".into(), "30".into());
        match q.get("status").map(String::as_str) {
            Some("all") => {
                query.remove("status");
            }
            None => {
                query.insert("status".into(), "pending".into());
            }
            _ => (),
        }
    }
    let (page, limit) = read::paging(kind, &query)?;
    let (data, counts) = if comments {
        let (items, totals) = tokio::try_join!(read::paged(s, kind, &query, modules), async {
            let counts: Value = sqlx::query_scalar(
                "SELECT jsonb_build_object('all',count(*),
            'pending',count(*) FILTER(WHERE status='pending'),'approved',count(*) FILTER(WHERE status='approved'),
            'spam',count(*) FILTER(WHERE status='spam')) FROM comments",
            )
            .fetch_one(&s.db)
            .await?;
            Ok(counts)
        })?;
        (items, totals)
    } else {
        (read::paged(s, kind, &query, modules).await?, Value::Null)
    };
    let total = num(&data, "total");
    let terms = q.get("search").map_or("", String::as_str);
    let items = rows(&data["items"]);
    let (title, desc, placeholder, empty, symbol) = match kind {
        "posts" => (
            "文章管理",
            format!("共 {total} 篇"),
            "搜索标题或 slug…",
            if terms.is_empty() {
                "还没有文章"
            } else {
                "没有匹配的文章"
            },
            "file-text",
        ),
        "comments" => (
            "评论管理",
            "审核通过后评论才会在前台显示".into(),
            "搜索昵称、邮箱或内容…",
            if terms.is_empty() {
                "没有符合条件的评论"
            } else {
                "没有匹配的评论"
            },
            "message-square",
        ),
        _ => (
            "用户管理",
            format!("共 {total} 位注册用户"),
            "搜索昵称或邮箱…",
            if terms.is_empty() {
                "还没有注册用户"
            } else {
                "没有匹配的用户"
            },
            "users",
        ),
    };
    let add = if kind == "posts" {
        btn("href=\"/admin/posts/new\"", "写文章", "pen-line", "")
    } else {
        String::new()
    };
    let mut body = heading(
        if kind == "posts" { "内容" } else { "社区" },
        title,
        &desc,
        &add,
    );
    body += &filters(kind, q, terms, placeholder, &counts);
    if items.is_empty() {
        let create = if kind == "posts" && terms.is_empty() && total == 0 {
            btn("href=\"/admin/posts/new\"", "写第一篇", "", "sm mt-4")
        } else {
            String::new()
        };
        body += &blank(symbol, empty, &create);
    } else {
        if kind != "users" {
            body += r#"<label class="eyebrow mb-3 flex w-fit items-center gap-2.5 px-2 select-none md:px-3">
                <input type="checkbox" data-select-all class="size-4">全选本页</label>"#;
        }
        body += r#"<ul class="ledger">"#;
        for v in items {
            let row = match kind {
                "posts" => post(v),
                "comments" => comment(v),
                _ => user(v, me),
            };
            body += &row;
        }
        body += "</ul>";
        if kind != "users" {
            body += &bulk_bar(kind);
        }
    }
    body += &pagination(q, total, page, limit);
    Ok(body)
}

fn filters(kind: &str, q: &Params, terms: &str, placeholder: &str, counts: &Value) -> String {
    let tabs: &[(&str, &str)] = match kind {
        "posts" => &[("", "全部"), ("published", "已发布"), ("draft", "草稿")],
        "comments" => &[
            ("pending", "待审核"),
            ("approved", "已通过"),
            ("spam", "垃圾"),
            ("all", "全部"),
        ],
        _ => &[],
    };
    let current = q.get("status").map_or(
        if kind == "comments" { "pending" } else { "" },
        String::as_str,
    );
    let mut chips = String::new();
    for &(key, label) in tabs {
        let query =
            serde_urlencoded::to_string([("status", key), ("search", terms)]).unwrap_or_default();
        let count = if counts.is_null() {
            String::new()
        } else {
            format!("<sup>{}</sup>", num(counts, key))
        };
        chips += &format!(
            r#"<a class="chip" href="?{}"{}>{label}{count}</a>"#,
            esc(&query),
            active(current == key)
        );
    }
    let align = if tabs.is_empty() {
        "max-w-xs"
    } else {
        "sm:ml-auto sm:max-w-xs"
    };
    if !chips.is_empty() {
        chips = format!(r#"<div class="flex flex-wrap gap-1">{chips}</div>"#);
    }
    format!(
        r#"<div class="mb-8 flex flex-wrap items-center gap-x-6 gap-y-4">{chips}
        <form method="get" class="relative flex w-full items-center {align}" role="search">
        {}<input name="status" type="hidden" value="{}">
        <input name="search" aria-label="{placeholder}" type="search" value="{}" placeholder="{placeholder}" maxlength="100" class="field !pl-7 !pr-8">
        </form></div>"#,
        icon(
            "search",
            "pointer-events-none absolute left-0 size-4 text-faint"
        ),
        esc(current),
        esc(terms)
    )
}

fn bulk_bar(kind: &str) -> String {
    let (noun, buttons) = if kind == "posts" {
        (
            "篇",
            btn("data-bulk=publish", "发布", "", "sm secondary")
                + &btn("data-bulk=draft", "转草稿", "", "sm secondary")
                + &btn("data-bulk=feature", "精选", "", "sm ghost"),
        )
    } else {
        (
            "条",
            btn("data-bulk=approve", "通过", "", "sm secondary")
                + &btn("data-bulk=spam", "标记垃圾", "", "sm ghost"),
        )
    };
    format!(
        r#"<div hidden data-bulk-bar="{kind}" class="bulk-bar fixed bottom-6 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-4 rounded-3xl bg-[var(--bg)] py-2 pl-6 pr-2 text-body sm:rounded-full">
      <p class="whitespace-nowrap text-sm">已选 <span data-count class="font-mono tabular-nums"></span> {noun}</p>
      <div class="h-4 w-px bg-[var(--line-strong)] max-sm:hidden"></div>
      <div class="flex flex-wrap items-center gap-2">{buttons}{}
      <button data-bulk="cancel" class="capsule capsule--xs text-xs text-muted hover:text-body">取消</button></div></div>"#,
        btn("data-bulk=delete", "删除", "trash-2", "sm danger")
    )
}

fn post(v: &Value) -> String {
    let id = num(v, "id");
    let title = e(v, "title");
    let slug = e(v, "slug");
    let published = text(v, "status") == "published";
    let category = if text(v, "categoryName").is_empty() {
        String::new()
    } else {
        format!(
            r#"<span class="inline-flex items-center gap-1.5 font-sans"><span class="size-1.5 rounded-full" style="background:{}"></span>{}</span>"#,
            e(v, "categoryColor"),
            e(v, "categoryName")
        )
    };
    let time = if text(v, "publishedAt").is_empty() {
        "未发布".to_owned()
    } else {
        date(text(v, "publishedAt"), "%Y-%m-%d")
    };
    let link = if published {
        format!(
            r#"<a href="/posts/{slug}" target="_blank" rel="noopener" aria-label="在新标签页查看 {title}" class="icon-btn max-md:hidden">{}</a>"#,
            icon("external-link", "size-3.5")
        )
    } else {
        r#"<span class="size-8 shrink-0 max-md:hidden" aria-hidden="true"></span>"#.to_owned()
    };
    let featured = v["featured"] == true;
    let (star_tip, star) = if featured {
        ("取消精选", icon("star", "size-4 fill-current text-accent"))
    } else {
        ("设为精选", icon16("star"))
    };
    format!(
        r#"<li class="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 py-4 transition-colors has-checked:bg-subtle sm:flex-nowrap md:gap-x-4 md:px-3">
      <input type="checkbox" data-select="{id}" aria-label="选择 {title}" class="size-4 shrink-0">
      <div class="min-w-0 flex-1 max-sm:basis-[calc(100%-1.75rem)]">
        <a href="/admin/posts/{id}" class="block truncate font-serif text-base transition-colors hover:text-accent">{title}</a>
        <div class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-faint">
          {category}<span>{time}</span><span class="inline-flex items-center gap-1">{}{}</span>
          <span class="truncate font-mono max-sm:hidden">/{slug}</span></div></div>
      <button data-toggle="featured" data-id="{id}" class="icon-btn max-sm:ml-auto" title="{star_tip}" aria-label="{star_tip}" aria-pressed="{featured}">{star}</button>
      <button data-toggle="status" data-id="{id}" title="切换为{}" class="capsule capsule--xs w-20 justify-center hover:bg-subtle">{}</button>
      {link}{}</li>"#,
        icon("eye", "size-3"),
        num(v, "views"),
        if published { "草稿" } else { "发布" },
        status(text(v, "status")),
        delete("posts", id)
    )
}

fn comment(v: &Value) -> String {
    let id = num(v, "id");
    let name = e(v, "authorName");
    let st = text(v, "status");
    let badge = if v["isAuthor"] == true {
        r#"<span class="eyebrow !text-accent">作者</span>"#
    } else {
        ""
    };
    let mut buttons = String::new();
    if st != "approved" {
        buttons += &btn(
            &format!("data-status=approved data-record=comments/{id}"),
            "通过",
            "check",
            "sm secondary",
        );
    }
    if st != "spam" {
        buttons += &btn(
            &format!("data-status=spam data-record=comments/{id}"),
            "标记垃圾",
            "",
            "sm ghost",
        );
    }
    buttons += &btn(
        &format!("data-reveal=reply-{id}"),
        "回复",
        "reply",
        "sm ghost",
    );
    buttons += &delete("comments", id);
    format!(
        r#"<li class="px-2 py-6 transition-colors has-checked:bg-subtle md:px-3">
      <div class="flex flex-wrap items-start justify-between gap-3"><div class="flex min-w-0 gap-3">
        <input type="checkbox" data-select="{id}" aria-label="选择 {name} 的评论" class="mt-1 size-4 shrink-0">
        <div class="min-w-0"><p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"><span class="font-medium">{name}</span>{badge}{}</p>
          <p class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-faint">
            <span class="font-mono">{}</span><time class="meta-sep font-mono">{}</time>
            <a href="/posts/{}#comments" target="_blank" rel="noopener" class="meta-sep"><span class="link-line hover:text-body">{}</span></a>
          </p></div></div><div class="flex shrink-0 items-center gap-1">{buttons}</div></div>
      <p class="selectable mt-4 max-w-[42rem] whitespace-pre-wrap pl-7 text-[15px] leading-[1.85] text-muted">{}</p>
      <form hidden id="reply-{id}" class="mt-5 flex items-end gap-3 pl-7" data-api="comments/reply">
        <input type="hidden" name="postId" value="{}"><input type="hidden" name="parentId" value="{id}">
        <textarea required name="content" rows="2" maxlength="2000" placeholder="以作者身份回复，免审核直接显示" class="field flex-1"></textarea>{}
      </form></li>"#,
        status(st),
        e(v, "authorEmail"),
        date(text(v, "createdAt"), "%Y-%m-%d %H:%M"),
        e(v, "postSlug"),
        e(v, "postTitle"),
        e(v, "content"),
        num(v, "postId"),
        btn("type=submit", "发送", "send", "")
    )
}

fn user(v: &Value, me: i64) -> String {
    let id = num(v, "id");
    let name = e(v, "name");
    let admin = text(v, "role") == "super_admin";
    let role = if admin {
        r#"<span class="eyebrow shrink-0 !text-accent">超管</span>"#
    } else {
        ""
    };
    let current = if id == me {
        r#"<span class="status status-ok">当前登录</span>"#
    } else {
        ""
    };
    let last = if text(v, "lastLoginAt").is_empty() {
        "从未登录".into()
    } else {
        format!("最后登录 {}", date(text(v, "lastLoginAt"), "%-m-%-d %H:%M"))
    };
    let del = if admin || id == me {
        r#"<span class="size-8"></span>"#.into()
    } else {
        delete("users", id)
    };
    let comments = if let Some(count) = v["commentCount"].as_i64() {
        format!(
            r#"<span class="meta-sep"><span class="inline-flex items-center gap-1">{}{count}</span></span>"#,
            icon("message-square", "size-3")
        )
    } else {
        String::new()
    };
    format!(
        r#"<li class="flex items-center gap-3 px-2 py-4 md:gap-4 md:px-3">
      {}<div class="min-w-0 flex-1">
        <form hidden id="user-{id}" data-api="users/{id}" data-method="PATCH" class="flex flex-wrap items-center gap-2">
          <input name="name" value="{name}" required maxlength="100" aria-label="昵称" class="field !h-8 min-w-0 flex-1 sm:max-w-xs">
          {}<button data-reveal="user-{id}" type="button" class="link-line whitespace-nowrap text-xs text-muted hover:text-body">取消</button></form>
        <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"><span class="truncate font-medium">{name}</span>{role}{current}</p>
        <div class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-faint">
          <span class="truncate">{}</span>{comments}
          <span class="meta-sep max-sm:hidden">注册 {}</span><span class="meta-sep max-md:hidden">{last}</span>
        </div></div><div class="flex shrink-0 items-center gap-1">{}{del}</div></li>"#,
        avatar(v),
        btn("type=submit", "保存", "", "sm"),
        e(v, "email"),
        date(text(v, "createdAt"), "%Y-%m-%d"),
        action(&format!("data-reveal=user-{id}"), "改昵称", "pencil")
    )
}
