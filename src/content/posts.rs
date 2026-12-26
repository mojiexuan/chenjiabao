use super::{Params, library, num, param, throttle};
use crate::{AppState, Context, Error, Result, account, markdown};
use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::sync::Arc;

pub(super) const LIVE: &str = "p.status='published' AND p.published_at<=now()";
const CARD: &str = r#"p.id,p.slug,p.title,p.excerpt,p.cover_image "coverImage",p.published_at "publishedAt",
 p.views,p.reading_time "readingTime",p.featured,
 CASE WHEN c.id IS NOT NULL THEN jsonb_build_object('slug',c.slug,'name',c.name,'color',c.color) END category"#;
const JOIN: &str = "FROM posts p LEFT JOIN categories c ON c.id=p.category_id";

pub async fn list(s: &AppState, c: &Context, params: &Params) -> Result<Arc<Value>> {
    let page = num(params, "page", 1, 10_000)?;
    let size = num(params, "perPage", 10, 50)?;
    let q = param(params, "q", 100)?;
    let category = param(params, "category", 191)?;
    let tag = param(params, "tag", 191)?;
    let featured = match params.get("featured").map(String::as_str) {
        Some("true") => true,
        None | Some("false") => false,
        _ => return Err(Error::bad_request("筛选条件不正确")),
    };
    if !q.is_empty() {
        throttle(s, c, "posts-search", 30).await?
    }
    let query = format!(
        r#"WITH filtered AS (
       SELECT {CARD} {JOIN} WHERE {LIVE}
       AND (NOT $1 OR p.featured) AND ($2='' OR c.slug=$2)
       AND ($3='' OR EXISTS(SELECT 1 FROM posts_to_tags pt JOIN tags t ON pt.tag_id=t.id WHERE pt.post_id=p.id AND t.slug=$3))
       AND ($4='%%' OR p.title ILIKE $4 OR p.excerpt ILIKE $4)
    ) SELECT (SELECT count(*) FROM filtered),
      coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM filtered ORDER BY "publishedAt" DESC,id DESC LIMIT $5 OFFSET $6) x),'[]')"#
    );
    let load = async {
        let (total, items): (i64, Value) = sqlx::query_as(&query)
            .bind(featured)
            .bind(category)
            .bind(tag)
            .bind(format!("%{q}%"))
            .bind(size)
            .bind((page - 1) * size)
            .fetch_one(&s.db)
            .await?;
        Ok(
            json!({"items":items,"total":total,"page":page,"perPage":size,"totalPages":(total+size-1)/size}),
        )
    };
    if q.is_empty() {
        s.cached(
            format!("posts:{page}:{size}:{featured}:{category:?}:{tag:?}"),
            load,
        )
        .await
    } else {
        load.await.map(Arc::new)
    }
}

async fn recent(s: &AppState, featured: bool, limit: i32) -> Result<Vec<Value>> {
    let query = format!(
        "SELECT to_jsonb(x) FROM (SELECT {CARD} {JOIN} WHERE {LIVE} AND (NOT $1 OR p.featured) ORDER BY p.published_at DESC,p.id DESC LIMIT $2)x"
    );
    Ok(sqlx::query_scalar(&query)
        .bind(featured)
        .bind(limit)
        .fetch_all(&s.db)
        .await?)
}
pub async fn feed(s: &AppState) -> Result<Vec<Value>> {
    recent(s, false, 50).await
}
pub async fn home(s: &AppState) -> Result<Value> {
    let sql = format!(
        r#"SELECT jsonb_build_object('posts',count(*),'views',coalesce(sum(p.views),0),
     'videos',(SELECT count(*) FROM videos WHERE visible),
     'photos',(SELECT count(*) FROM photos ph JOIN albums a ON ph.album_id=a.id WHERE a.visible))
     FROM posts p WHERE {LIVE}"#
    );
    let stats = async { Ok::<Value, Error>(sqlx::query_scalar(&sql).fetch_one(&s.db).await?) };
    let (mut showcase, mut latest, stats, categories, projects) = tokio::try_join!(
        recent(s, true, 2),
        recent(s, false, 6),
        stats,
        library::list(s, "categories"),
        library::list(s, "featured")
    )?;
    if showcase.is_empty() {
        showcase.extend(latest.iter().take(2).cloned());
    }
    latest.retain(|p| !showcase.iter().any(|item| item["id"] == p["id"]));
    latest.truncate(3);
    Ok(
        json!({"showcase":showcase,"recent":latest,"stats":stats,"categories":categories,"projects":projects}),
    )
}
pub async fn sitemap_posts(s: &AppState) -> Result<Vec<Value>> {
    let sql = format!(
        "SELECT jsonb_build_object('slug',p.slug,'date',greatest(p.updated_at,p.published_at)) FROM posts p WHERE {LIVE} ORDER BY p.published_at DESC"
    );
    Ok(sqlx::query_scalar(&sql).fetch_all(&s.db).await?)
}
pub async fn og_meta(s: &AppState, slug: &str) -> Result<Value> {
    Ok(sqlx::query_scalar(&format!("SELECT jsonb_build_object('category',c.name,'title',p.title,'date',p.published_at,'readingTime',p.reading_time) {JOIN} WHERE {LIVE} AND p.slug=$1"))
        .bind(slug).fetch_one(&s.db).await?)
}

async fn post(s: &AppState, slug: &str) -> Result<(i32, DateTime<Utc>, String, Value)> {
    let sql = format!(
        r#"SELECT id,"updatedAt",content,to_jsonb(x)-'content'-'featured' FROM (SELECT {CARD},
    p.updated_at "updatedAt",p.content,p.seo_title "seoTitle",p.seo_description "seoDescription",p.og_image "ogImage",
    coalesce((SELECT jsonb_agg(jsonb_build_object('slug',t.slug,'name',t.name) ORDER BY t.id)
        FROM posts_to_tags pt JOIN tags t ON t.id=pt.tag_id WHERE pt.post_id=p.id),'[]') tags,
    (CASE WHEN nullif(p.cover_image,'') IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('url',p.cover_image,'width',null,'height',null)) END) ||
    coalesce((SELECT jsonb_agg(jsonb_build_object('url',url,'width',width,'height',height) ORDER BY "order",id)
         FROM post_covers WHERE post_id=p.id),'[]') covers
    {JOIN} WHERE {LIVE} AND p.slug=$1) x"#
    );
    Ok(sqlx::query_as(&sql).bind(slug).fetch_one(&s.db).await?)
}
async fn related(s: &AppState, id: i32) -> Result<Vec<Value>> {
    let sql=format!("SELECT to_jsonb(x) FROM (SELECT {CARD} {JOIN} WHERE {LIVE} AND p.id<>$1
        ORDER BY (p.category_id=(SELECT category_id FROM posts WHERE id=$1)) DESC NULLS LAST, p.published_at DESC,p.id DESC LIMIT 3)x");
    Ok(sqlx::query_scalar(&sql).bind(id).fetch_all(&s.db).await?)
}
async fn adjacent(s: &AppState, id: i32) -> Result<Value> {
    let sql=format!("SELECT jsonb_build_object(
    'prev',(SELECT jsonb_build_object('slug',p.slug,'title',p.title) FROM posts p WHERE {LIVE} AND (p.published_at,p.id)<(x.published_at,x.id) ORDER BY p.published_at DESC,p.id DESC LIMIT 1),
    'next',(SELECT jsonb_build_object('slug',p.slug,'title',p.title) FROM posts p WHERE {LIVE} AND (p.published_at,p.id)>(x.published_at,x.id) ORDER BY p.published_at,p.id LIMIT 1)) FROM posts x WHERE x.id=$1");
    Ok(sqlx::query_scalar(&sql).bind(id).fetch_one(&s.db).await?)
}

pub async fn detail(s: &AppState, c: &Context, slug: &str) -> Result<Arc<Value>> {
    let data = s
        .cached(format!("article:{slug}"), load_article(s, slug))
        .await?;
    let id = data["post"]["id"].as_i64().ok_or_else(Error::internal)?;
    let count = s.clone();
    let ip = hex::encode(Sha256::digest(format!("{}{}", c.ip, s.secret)));
    tokio::spawn(async move {
        if count.allow(&format!("view:{id}:{ip}"), 1, 86400).await {
            let _ = sqlx::query("UPDATE posts SET views=views+1 WHERE id=$1")
                .bind(id)
                .execute(&count.db)
                .await;
        }
    });
    Ok(data)
}

async fn load_article(s: &AppState, slug: &str) -> Result<Value> {
    let (id, updated, text, post) = post(s, slug).await?;
    let key = format!("{id}:{}", updated.timestamp_micros());
    let render = async {
        s.rendered
            .try_get_with(key, async { markdown::run(s, text).await.map(Arc::new) })
            .await
            .map_err(|e: Arc<Error>| (*e).clone())
    };
    let (render, comments, related, adjacent) = tokio::try_join!(
        render,
        comment_page(s, id, 1, 10),
        related(s, id),
        adjacent(s, id)
    )?;
    Ok(
        json!({"post":post,"html":render.html,"toc":render.toc,"comments":comments,"related":related,"adjacent":adjacent}),
    )
}

pub async fn comments(s: &AppState, slug: &str, p: &Params) -> Result<Value> {
    let id: i32 = sqlx::query_scalar(&format!("SELECT id FROM posts p WHERE {LIVE} AND slug=$1"))
        .bind(slug)
        .fetch_one(&s.db)
        .await?;
    comment_page(s, id, num(p, "page", 1, 10000)?, num(p, "limit", 10, 50)?).await
}
async fn comment_page(s: &AppState, id: i32, page: i64, limit: i64) -> Result<Value> {
    let mut result:Value=sqlx::query_scalar(r#"WITH RECURSIVE thread AS (
      (SELECT id,parent_id,author_name,author_email,author_website,content,is_author,created_at FROM comments
        WHERE post_id=$1 AND status='approved' AND parent_id IS NULL ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3)
      UNION ALL
      SELECT c.id,c.parent_id,c.author_name,c.author_email,c.author_website,c.content,c.is_author,c.created_at
        FROM comments c JOIN thread t ON c.parent_id=t.id WHERE c.post_id=$1 AND c.status='approved'
    ) SELECT jsonb_build_object(
        'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'parentId',parent_id,'authorName',author_name,
        'emailHash',author_email,'authorWebsite',author_website,'content',content,'isAuthor',is_author,'createdAt',created_at)
        ORDER BY (parent_id IS NULL) DESC,CASE WHEN parent_id IS NULL THEN created_at END DESC,created_at,id) FROM thread),'[]'),
        'totalRoots',count(*) FILTER (WHERE parent_id IS NULL),'total',count(*)) FROM comments
        WHERE post_id=$1 AND status='approved'"#).bind(id).bind(limit).bind((page-1)*limit).fetch_one(&s.db).await?;
    for item in result["items"].as_array_mut().into_iter().flatten() {
        item["emailHash"] = json!(account::email_hash(&account::decrypt_email(
            item["emailHash"].as_str().unwrap_or_default()
        )));
    }
    result["page"] = json!(page);
    result["perPage"] = json!(limit);
    Ok(result)
}
pub async fn export(s: &AppState, c: &Context, slug: &str) -> Result<Value> {
    let (_, _, content, p) = post(s, slug).await?;
    let text = |k: &str| p[k].as_str().unwrap_or_default();
    let title = text("title");
    let author = c.settings["authorName"]
        .as_str()
        .filter(|s| !s.is_empty())
        .or_else(|| c.settings["siteName"].as_str())
        .unwrap_or("");
    let date = |key: &str| {
        DateTime::parse_from_rfc3339(text(key))
            .map(|d| {
                d.with_timezone(&chrono::FixedOffset::east_opt(28800).unwrap())
                    .format("%Y-%m-%d")
                    .to_string()
            })
            .unwrap_or_default()
    };
    let mut meta = format!(
        "- 作者：{author}\n- 发布：{}\n- 更新：{}",
        date("publishedAt"),
        date("updatedAt")
    );
    if let Some(name) = p["category"]["name"].as_str() {
        meta.push_str(&format!("\n- 分类：{name}"))
    }
    let tags = p["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|t| t["name"].as_str())
        .collect::<Vec<_>>();
    if !tags.is_empty() {
        meta.push_str(&format!("\n- 标签：{}", tags.join(", ")))
    }
    meta.push_str(&format!("\n- 原文：{}/posts/{}", c.base, text("slug")));
    let summary = text("excerpt");
    let quote = if summary.is_empty() {
        String::new()
    } else {
        format!("> {summary}\n\n")
    };
    let abstract_text = if summary.is_empty() {
        "（无摘要）"
    } else {
        summary
    };
    Ok(
        json!({"markdown":format!("# {title}\n\n{quote}{meta}\n\n---\n\n{content}\n"),
        "llm":format!("# {title}\n\n{meta}\n\n## 摘要\n{abstract_text}\n\n## 正文\n\n{content}\n")}),
    )
}
