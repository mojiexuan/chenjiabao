use super::*;
use crate::{
    kernel::Module,
    plugins::business::{Query as Aggregate, aggregate},
};
use chrono::{Timelike, Utc};
use ui::*;

// These core queries do not depend on any optional module's tables.
const SUMMARY: &str = r#"
SELECT jsonb_build_object(
'posts',(SELECT jsonb_build_object('published',count(*) FILTER(WHERE status='published'),
    'draft',count(*) FILTER(WHERE status='draft')) FROM posts),
'users',(SELECT jsonb_build_object('total', count(*),'admin',count(*) FILTER(WHERE role='super_admin')) FROM users),
'videos',(SELECT count(*) FROM videos),
'media',(SELECT count(*) FROM media),
'views',(SELECT coalesce(sum(views),0) FROM posts),
'recent',COALESCE((SELECT jsonb_agg(r) FROM (
    SELECT id,title,slug,status,updated_at FROM posts ORDER BY updated_at DESC,id DESC LIMIT 6) r),'[]'),
'top_posts',COALESCE((SELECT jsonb_agg(r) FROM (
    SELECT id,title,slug,views FROM posts WHERE status='published' AND published_at<=now()
    ORDER BY views DESC,id DESC LIMIT 5) r),'[]'),
'recent_users',COALESCE((SELECT jsonb_agg(r) FROM (
    SELECT id,email,name,avatar,role,created_at,last_login_at FROM users ORDER BY created_at DESC,id DESC LIMIT 5) r),'[]'))
"#;
const TREND: &str = r#"
WITH today AS (SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date AS day),
days AS (SELECT day-i AS d FROM today,generate_series(0,13) i),
entries AS (
  SELECT (created_at AT TIME ZONE 'Asia/Shanghai')::date d,'posts' kind FROM posts WHERE created_at>=now()-interval '14 days'
  UNION ALL
  SELECT (created_at AT TIME ZONE 'Asia/Shanghai')::date,'users' FROM users WHERE created_at>=now()-interval '14 days')
SELECT to_char(d,'MM-DD'),count(*) FILTER(WHERE kind='posts'),
       count(*) FILTER(WHERE kind='users')
  FROM days LEFT JOIN entries USING(d) GROUP BY d ORDER BY d
"#;

pub async fn data(s: &AppState, modules: Modules) -> Result<Value> {
    let projection = |module: Module| async move {
        if !modules.has(module) {
            return Ok(None);
        }
        Ok(aggregate::optional(s, module, Aggregate::Dashboard).await)
    };
    let (raw, days, comments, links, gallery) = tokio::try_join!(
        async { Ok::<Value, Error>(sqlx::query_scalar(SUMMARY).fetch_one(&s.db).await?) },
        async {
            Ok(sqlx::query_as::<_, (String, i64, i64)>(TREND)
                .fetch_all(&s.db)
                .await?)
        },
        projection(Module::Comments),
        projection(Module::Links),
        projection(Module::Gallery)
    )?;
    let mut body = read::camel(raw);
    let mut trends = json!({});
    if let Some(mut stats) = comments {
        body["comments"] = stats["summary"].take();
        trends["comments"] = stats["trend"].take();
    }
    if let Some(stats) = links {
        body["links"] = stats;
    }
    if let Some(mut stats) = gallery {
        body["photos"] = stats["photos"].take();
        body["albums"] = stats["albums"].take();
    }
    trends["posts"] = Value::Array(
        days.iter()
            .map(|row| json!({"label":row.0,"value":row.1}))
            .collect(),
    );
    trends["users"] = Value::Array(
        days.iter()
            .map(|row| json!({"label":row.0,"value":row.2}))
            .collect(),
    );
    for (key, weekly) in [
        ("posts", "weeklyPosts"),
        ("users", "weeklyUsers"),
        ("comments", "weeklyComments"),
    ] {
        if let Some(points) = trends[key].as_array() {
            trends[weekly] = json!(
                points
                    .iter()
                    .rev()
                    .take(7)
                    .map(|point| num(point, "value"))
                    .sum::<i64>()
            );
        }
    }
    body["trends"] = trends;
    Ok(body)
}

fn sparkline(data: &Value, total: i64) -> String {
    let list = rows(data);
    let peak = list
        .iter()
        .map(|v| num(v, "value"))
        .max()
        .unwrap_or(1)
        .max(1) as f64;
    let points = list
        .iter()
        .enumerate()
        .map(|(i, d)| {
            format!(
                "{:.2},{:.2}",
                i as f64 * 100.0 / (list.len() - 1).max(1) as f64,
                26.0 - 24.0 * num(d, "value") as f64 / peak
            )
        })
        .collect::<Vec<_>>()
        .join(" ");
    format!(
        r#"<div class="mt-5"><svg class="h-7 w-full" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="0,28 {points} 100,28" fill="var(--accent)" opacity=".1"/>
        <polyline points="{points}" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      </svg><p class="mt-2 font-mono text-xs text-faint">近 7 日 +{total}</p></div>"#
    )
}

fn report(d: &Value) -> String {
    let comments = d.get("comments").is_some();
    let mut cells = String::from(if comments {
        r#"<div class="-mt-10 grid grid-cols-2 border-b border-[var(--line-strong)] md:-mt-12 lg:grid-cols-4">"#
    } else {
        r#"<div class="-mt-10 grid grid-cols-1 border-b border-[var(--line-strong)] md:-mt-12 sm:grid-cols-3">"#
    });
    for (kind, name, value, weekly, foot, classes) in [
        (
            "posts",
            "文章",
            num(&d["posts"], "published"),
            "weeklyPosts",
            format!("{} 篇草稿", num(&d["posts"], "draft")),
            "",
        ),
        (
            "comments",
            "评论",
            num(&d["comments"], "approved"),
            "weeklyComments",
            format!("{} 条待审", num(&d["comments"], "pending")),
            "border-l border-hairline pl-5 lg:pl-6",
        ),
        (
            "",
            "阅读",
            num(d, "views"),
            "",
            "累计浏览量".into(),
            "max-lg:border-t max-lg:border-[var(--line)] lg:border-l lg:border-[var(--line)] lg:pl-6",
        ),
        (
            "users",
            "用户",
            num(&d["users"], "total"),
            "weeklyUsers",
            format!("{} 位超管", num(&d["users"], "admin")),
            "border-l border-hairline pl-5 lg:pl-6 max-lg:border-t max-lg:border-[var(--line)]",
        ),
    ] {
        let classes = match (comments, kind) {
            (false, "comments") => continue,
            (false, "" | "users") => "border-hairline max-sm:border-t sm:border-l sm:pl-5",
            _ => classes,
        };
        let (start, end, arrow, chart) = if kind.is_empty() {
            ("div".to_owned(), "div", String::new(), String::new())
        } else {
            (
                format!("a href=\"/admin/{kind}\""),
                "a",
                icon(
                    "arrow-up-right",
                    "size-4 text-faint transition-transform group-hover:rotate-45 group-hover:text-accent",
                ),
                sparkline(&d["trends"][kind], num(&d["trends"], weekly)),
            )
        };
        cells += &format!(
            r#"<{start} class="group relative flex flex-col py-7 pr-5 {classes}"><div class="flex items-start justify-between gap-3"><p class="eyebrow">{name}</p>{arrow}</div>
            <p class="mt-5 font-serif text-[2.75rem] leading-none tabular-nums">{value}</p>{chart}<p class="mt-1.5 text-xs text-faint">{foot}</p></{end}>"#
        )
    }
    cells += "</div>";
    let mut notices = String::new();
    for (kind, label) in [("comments", "条评论待审核"), ("links", "个友链申请")] {
        let count = num(&d[kind], "pending");
        if count > 0 {
            notices += &format!(
                r#"<a href="/admin/{kind}?status=pending" class="group inline-flex items-center gap-2 text-sm"><span class="link-line">{count} {label}</span>{}</a>"#,
                icon16("arrow-right")
            )
        }
    }
    if !notices.is_empty() {
        cells += &format!(
            r#"<div class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-hairline pb-6"><p class="eyebrow flex items-center gap-2 !text-accent"><span class="size-2 rounded-full bg-accent"></span>待处理</p>{notices}</div>"#
        )
    }
    cells
}

pub async fn home(s: &AppState, ctx: &Context) -> Result<String> {
    let d = data(s, ctx.modules).await?;
    let greet = match (Utc::now() + chrono::Duration::hours(8)).hour() {
        0..6 => "凌晨好",
        6..12 => "早上好",
        12..14 => "中午好",
        14..18 => "下午好",
        _ => "晚上好",
    };
    let name = ctx.user.as_ref().map_or("", |u| text(u, "name"));
    let title = format!("{greet}，{name}");
    let new = btn("href=\"/admin/posts/new\"", "写文章", "pen-line", "");
    let actions = btn("href=\"/admin\"", "刷新", "refresh-cw", "secondary") + &new;
    let mut body = heading("概览 / Overview", &title, "站点全貌与最近动向", &actions) + &report(&d);
    body += r#"<div class="mt-16 grid grid-cols-1 gap-x-12 gap-y-16 lg:grid-cols-2">"#;
    for (key, label, hint, empty) in [
        ("topPosts", "最受欢迎", "Top · 阅读", "还没有阅读数据"),
        ("recentUsers", "最近用户", "Newcomers", "还没有用户注册"),
        (
            "recent",
            "最近编辑",
            r#"<a href="/admin/posts" class="link-line">全部文章</a>"#,
            "还没有内容，从写第一篇文章开始。",
        ),
    ] {
        let class = if key == "recent" {
            body += "</div>";
            "mt-16"
        } else {
            ""
        };
        body += &format!(
            r#"<section class="{class}"><h2 class="mb-5 flex items-baseline justify-between"><span class="font-serif text-xl">{label}</span><span class="eyebrow">{hint}</span></h2>"#
        );
        if rows(&d[key]).is_empty() {
            body += &format!(
                r#"<div class="ledger-empty">{empty}{}</div></section>"#,
                if key == "recent" {
                    format!("<div class=\"mt-5\">{new}</div>")
                } else {
                    String::new()
                }
            );
            continue;
        }
        body += r#"<ul class="ledger">"#;
        for (i, v) in rows(&d[key]).iter().enumerate() {
            let item = match key {
                "topPosts" => format!(
                    r#"<a href="/posts/{}" target="_blank" rel="noopener" class="group grid grid-cols-[2rem_1fr_auto] items-baseline gap-3 py-4"><span class="font-mono text-xs text-faint">{:02}</span><span class="min-w-0 truncate text-sm">{}</span><span class="font-mono text-xs text-muted">{}</span></a>"#,
                    e(v, "slug"),
                    i + 1,
                    e(v, "title"),
                    num(v, "views")
                ),
                "recentUsers" => format!(
                    r#"<a href="/admin/users?search={}" class="group flex items-center gap-3 py-3">{}<span class="min-w-0 flex-1 truncate text-sm">{} {}</span><span class="font-mono text-xs text-faint">{}</span></a>"#,
                    url::form_urlencoded::byte_serialize(text(v, "email").as_bytes())
                        .collect::<String>(),
                    avatar(v),
                    e(v, "name"),
                    if v["role"] == "super_admin" {
                        r#"<span class="eyebrow !text-accent">超管</span>"#
                    } else {
                        ""
                    },
                    date(text(v, "createdAt"), "%m.%d %H:%M")
                ),
                _ => format!(
                    r#"<a href="/admin/posts/{}" class="group grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 py-4 sm:grid-cols-[1fr_9rem_6rem]"><span class="min-w-0 truncate font-serif text-[1.0625rem]">{}</span><span class="font-mono text-xs text-faint max-sm:order-3 max-sm:col-span-2">{}</span><span class="justify-self-end">{}</span></a>"#,
                    num(v, "id"),
                    e(v, "title"),
                    date(text(v, "updatedAt"), "%Y.%m.%d %H:%M"),
                    status(text(v, "status"))
                ),
            };
            body += &format!("<li>{item}</li>");
        }
        body += "</ul></section>";
    }
    Ok(body)
}
