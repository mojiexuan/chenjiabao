use super::*;
use ui::*;

pub async fn render(
    s: &AppState,
    ctx: &Context,
    kind: &str,
    sub: &str,
    q: &Params,
    label: &str,
) -> Result<(String, String)> {
    let db = &s.db;
    if !sub.is_empty() {
        return match kind {
            "posts" => editor::render(db, sub).await,
            "albums" => gallery::album(db, id_of(sub)?).await,
            _ => Err(Error::not_found()),
        };
    }
    let body = match kind {
        "" => dashboard::home(s, ctx).await?,
        "posts" | "comments" | "users" => {
            lists::render(s, kind, q, num(ensure_admin(ctx)?, "id"), ctx.modules).await?
        }
        "settings" => settings::render(&ctx.settings, ctx.modules),
        "themes" => themes::render(ctx),
        "media" => gallery::media(s, q, ctx.modules).await?,
        "albums" => gallery::albums(&read::list(db, kind).await?),
        "toolbox" => toolbox::render(&read::list(db, kind).await?, q)?,
        "tags" => tags(&read::list(db, kind).await?),
        "links" => links(&read::list(db, kind).await?),
        _ => simple(kind, &read::list(db, kind).await?, q)?,
    };
    Ok((body, label.to_owned()))
}

fn simple(kind: &str, items: &Value, q: &Params) -> Result<String> {
    let (title, desc, add, item_name) = match kind {
        "categories" => (
            "分类管理",
            "每篇文章只能属于一个分类，颜色会用在前台标签上",
            "新建分类",
            "分类",
        ),
        "projects" => (
            "项目",
            "自己做的外部项目，显示在前台「项目」页，精选的会上首页",
            "添加项目",
            "项目",
        ),
        "videos" => (
            "视频管理",
            "支持 B站、YouTube 链接，或自托管视频文件",
            "添加视频",
            "视频",
        ),
        "socials" => (
            "社交账号",
            "会显示在首页、页脚和关于页",
            "添加账号",
            "社交账号",
        ),
        "timeline" => (
            "时间线",
            "显示在关于页的「一些节点」，按时间倒序排列",
            "添加节点",
            "时间线节点",
        ),
        _ => return Err(Error::not_found()),
    };
    let existing = forms::editing(items, q)?;
    let button = if existing.is_some() {
        btn(
            &format!("href=\"/admin/{kind}\""),
            "取消编辑",
            "x",
            "secondary",
        )
    } else {
        btn(
            "type=button data-reveal=edit",
            add,
            "plus",
            if kind == "categories" { "sm mb-4" } else { "" },
        )
    };
    let group = if kind == "socials" {
        "系统"
    } else {
        "内容"
    };
    let mut body = if kind == "categories" {
        heading(group, title, desc, "") + &button
    } else {
        heading(group, title, desc, &button)
    };
    let panel_title = if existing.is_some() {
        format!("编辑{item_name}")
    } else {
        add.to_owned()
    };
    body += &forms::panel(kind, existing, &panel_title);
    if rows(items).is_empty() {
        return Ok(body + &format!(r#"<div class="ledger-empty">还没有{item_name}</div>"#));
    }
    body += r#"<ul class="ledger">"#;
    for v in rows(items) {
        let id = num(v, "id");
        let visible = status(if v["visible"] == true {
            "visible"
        } else {
            "hidden"
        });
        let content = match kind {
            "categories" => format!(
                r#"<span class="size-3 shrink-0 rounded-full" style="background-color:{}"></span>
                <div class="min-w-0 flex-1"><p class="truncate font-serif text-base">{}</p>
                  <p class="mt-0.5 truncate font-mono text-xs text-faint">/{}</p></div>
                <span class="shrink-0 font-mono text-xs tabular-nums text-faint">{} 篇</span>"#,
                e(v, "color"),
                e(v, "name"),
                e(v, "slug"),
                num(v, "postCount")
            ),
            "socials" => format!(
                r#"<span class="grid size-9 shrink-0 place-items-center rounded-full bg-subtle">{}</span>
                <div class="min-w-0 flex-1"><p class="truncate text-sm">{}</p>{}</div>{visible}"#,
                icon16(match text(v, "icon") {
                    "x" => "twitter",
                    s => s,
                }),
                e(v, "label"),
                external(v)
            ),
            "timeline" => format!(
                r#"<div class="w-40 shrink-0"><p class="font-mono text-sm">{}</p><p class="mt-1 font-mono text-xs text-faint">{}</p></div>
                <div class="min-w-0 flex-1"><p class="font-serif text-xl">{}</p><p class="mt-1.5 leading-relaxed text-muted">{}</p></div>"#,
                date(text(v, "occurredAt"), "%Y-%m-%d"),
                date(text(v, "occurredAt"), "%H:%M:%S"),
                e(v, "title"),
                e(v, "description")
            ),
            "projects" => project(v, &visible),
            "videos" => video(v, &visible),
            _ => unreachable!(),
        };
        let classes = if kind == "timeline" {
            "flex-wrap items-start gap-x-6 gap-y-4 py-5"
        } else if kind == "projects" {
            "flex-wrap items-center gap-x-4 gap-y-2 py-4 sm:flex-nowrap"
        } else {
            "items-center gap-4 py-4"
        };
        body += &format!(
            r#"<li class="flex {classes} px-2 md:px-3">{content}
          <a href="?edit={id}#edit" class="link-line shrink-0 text-xs text-muted hover:text-body">编辑</a>{}</li>"#,
            delete(kind, id)
        );
    }
    Ok(body + "</ul>")
}

fn project(v: &Value, visible: &str) -> String {
    let cover = if text(v, "coverImage").is_empty() {
        format!(
            r#"<span class="font-serif text-xl text-faint">{}</span>"#,
            esc(&text(v, "name").chars().take(1).collect::<String>())
        )
    } else {
        format!(
            r#"<img src="{}" loading="lazy" alt="" class="size-full object-cover">"#,
            e(v, "coverImage")
        )
    };
    let year = v["year"]
        .as_i64()
        .map(|n| n.to_string())
        .unwrap_or_default();
    let star = if v["featured"] == true {
        icon("star", "size-3.5 shrink-0 fill-current text-accent")
    } else {
        String::new()
    };
    let host = url::Url::parse(text(v, "url"))
        .ok()
        .and_then(|url| url.host_str().map(esc))
        .unwrap_or_default();
    format!(
        r#"<span class="relative grid aspect-[4/3] w-16 shrink-0 place-items-center overflow-hidden rounded-[var(--radius-media)] bg-subtle">{cover}</span>
      <div class="min-w-0 flex-1 max-sm:basis-[calc(100%-5rem)]"><p class="flex items-center gap-2 truncate font-serif text-base">{}{star}</p>
        <div class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-faint">
        <span class="tabular-nums">{year}</span><a href="{}" target="_blank" rel="noopener noreferrer" class="truncate hover:text-body">{host}</a>
        <span class="truncate font-sans max-md:hidden">{}</span></div></div>{visible}"#,
        e(v, "name"),
        e(v, "url"),
        e(v, "techStack")
    )
}

fn video(v: &Value, visible: &str) -> String {
    let thumbnail = if text(v, "thumbnail").is_empty() {
        String::new()
    } else {
        format!(
            r#"<img src="{}" alt="" class="size-full object-cover" loading="lazy">"#,
            e(v, "thumbnail")
        )
    };
    let duration = num(v, "duration");
    let time = if duration > 0 {
        format!(
            r#"<span class="meta-sep tabular-nums">{}:{:02}</span>"#,
            duration / 60,
            duration % 60
        )
    } else {
        String::new()
    };
    let source = match text(v, "provider") {
        "youtube" => "YouTube",
        "bilibili" => "哔哩哔哩",
        _ => "自托管",
    };
    let hide = v["visible"] == true;
    format!(
        r#"<div class="relative aspect-video w-24 shrink-0 overflow-hidden rounded-[var(--radius-media)] bg-subtle">{thumbnail}</div>
        <div class="min-w-0 flex-1"><p class="truncate font-serif text-base">{}</p>
          <p class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-faint">
          <span class="eyebrow">{source}</span>{time}<span class="meta-sep max-sm:hidden">/{}</span></p></div>
          <button class="capsule capsule--xs hover:bg-subtle" data-visibility="{}" data-id="{}" title="{}">{visible}</button>"#,
        e(v, "title"),
        e(v, "slug"),
        !hide,
        num(v, "id"),
        if hide { "点击隐藏" } else { "点击显示" }
    )
}

fn external(v: &Value) -> String {
    let url = e(v, "url");
    format!(
        r#"<a href="{url}" target="_blank" rel="nofollow noopener" class="mt-0.5 block truncate font-mono text-xs text-faint transition-colors hover:text-body">{url}</a>"#
    )
}

fn links(items: &Value) -> String {
    let mut body = heading(
        "社区",
        "友链管理",
        "访客提交的申请会先进待审核",
        &btn("data-reveal=edit", "手动添加", "plus", ""),
    );
    body += &forms::panel("links", None, "手动添加友链（直接通过审核）");
    let mut approvals = String::new();
    let mut others = String::new();
    let mut count = 0;
    for v in rows(items) {
        let id = num(v, "id");
        let st = text(v, "status");
        let name = e(v, "name");
        let url = external(v);
        let del = delete("links", id);
        if st == "pending" {
            count += 1;
            approvals += &format!(
                r#"<li class="flex flex-wrap items-center gap-4 px-2 py-5 md:px-3">
              <div class="min-w-0 flex-1"><p class="font-serif text-lg">{name}</p>{url}
              <p class="mt-1.5 text-sm text-muted">{}</p><p class="mt-1 font-mono text-xs text-faint">{}</p></div>
              <div class="flex shrink-0 items-center gap-1">{}{}{del}</div></li>"#,
                e(v, "description"),
                e(v, "contactEmail"),
                btn(
                    &format!("data-status=approved data-record=links/{id}"),
                    "通过",
                    "check",
                    "sm"
                ),
                btn(
                    &format!("data-status=rejected data-record=links/{id}"),
                    "拒绝",
                    "",
                    "sm ghost"
                )
            );
        } else {
            let (next, title) = if st == "approved" {
                ("rejected", "点击改为拒绝")
            } else {
                ("approved", "点击通过")
            };
            others += &format!(
                r#"<li class="flex items-center gap-4 px-2 py-4 md:px-3">{}<div class="min-w-0 flex-1">
              <p class="truncate text-sm">{name}</p>{url}</div>
              <button data-status="{next}" data-record="links/{id}" title="{title}" class="capsule capsule--xs hover:bg-subtle">{}</button>{del}</li>"#,
                avatar(v),
                status(st)
            );
        }
    }
    if count > 0 {
        body += &format!(
            r#"<section class="mb-12"><p class="eyebrow mb-4">待审核 · {count}</p><ul class="ledger">{approvals}</ul></section>"#
        );
    }
    if !others.is_empty() {
        body += &format!(r#"<ul class="ledger">{others}</ul>"#);
    }
    if rows(items).is_empty() {
        body += r#"<div class="ledger-empty">还没有友链</div>"#;
    }
    body
}

fn tags(items: &Value) -> String {
    let mut body = heading(
        "内容",
        "标签管理",
        "文章里用逗号分隔就能自动创建标签，这里管理已有的",
        "",
    );
    body += &format!(
        r#"<form data-api="tags" class="mb-6 flex gap-3">
      <input name="name" required maxlength="60" placeholder="新标签名称" aria-label="新标签名称" class="field max-w-xs flex-1">
      {}</form>"#,
        btn("type=submit", "添加", "plus", "")
    );
    if rows(items).is_empty() {
        return body + r#"<div class="ledger-empty">还没有标签</div>"#;
    }
    body += r#"<ul class="flex flex-wrap gap-2.5">"#;
    for item in rows(items) {
        let id = num(item, "id");
        let name = e(item, "name");
        body += &format!(
            r#"<li class="group flex h-10 items-center gap-1.5 rounded-full border border-[var(--line-strong)] pl-4 pr-1.5 transition-colors hover:border-[var(--fg)]">
          <form class="flex items-center gap-1.5" hidden id="tag-{id}" data-api="tags/{id}" data-method="PUT">
          <input name="name" required maxlength="60" aria-label="标签名称" value="{name}" class="field !h-7 w-28">
          <button class="icon-btn" aria-label="保存">{}</button>{}</form>
          <span class="flex items-center gap-1.5"><span class="text-sm">#{name}</span><sup class="font-mono text-[10px] text-faint">{}</sup>{}{}</span>
          </li>"#,
            icon16("check"),
            action(&format!("data-reveal=tag-{id}"), "取消", "x"),
            num(item, "postCount"),
            action(&format!("data-reveal=tag-{id}"), "重命名", "pencil"),
            delete("tags", id)
        );
    }
    body + "</ul>"
}
