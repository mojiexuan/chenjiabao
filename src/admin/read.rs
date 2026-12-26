use super::*;
use crate::{
    kernel::Module,
    plugins::business::{Query as Aggregate, aggregate},
};

// 仅对 PG 返回的记录转换列名，设置键及富文本不经过这一步。
pub fn camel(value: Value) -> Value {
    match value {
        Value::Array(a) => Value::Array(a.into_iter().map(camel).collect()),
        Value::Object(o) => Value::Object(
            o.into_iter()
                .map(|(k, v)| {
                    let mut key = String::new();
                    let mut upper = false;
                    for c in k.chars() {
                        if c == '_' {
                            upper = true;
                        } else if upper {
                            key.push(c.to_ascii_uppercase());
                            upper = false;
                        } else {
                            key.push(c);
                        }
                    }
                    (key, camel(v))
                })
                .collect(),
        ),
        v => v,
    }
}

pub async fn badges(s: &AppState, modules: Modules) -> Result<(i64, i64)> {
    // Business pages receive the counts with their authenticated request.
    // A worker must never open a connection to a sibling.
    if let Some(counts) = s.business.badges() {
        return Ok(counts);
    }
    let pending = |module: Module| async move {
        if !modules.has(module) {
            return 0;
        }
        aggregate::optional(s, module, Aggregate::Pending)
            .await
            .and_then(|v| v.as_i64())
            .unwrap_or_default()
    };
    Ok(tokio::join!(
        pending(Module::Comments),
        pending(Module::Links)
    ))
}

pub async fn list(db: &PgPool, kind: &str) -> Result<Value> {
    let query = match kind {
        "categories"=> r#"SELECT c.*,count(p.id) post_count FROM categories c LEFT JOIN posts p ON p.category_id=c.id GROUP BY c.id ORDER BY c."order",c.id"#,
        "tags"=>"SELECT t.*,count(pt.post_id) post_count FROM tags t LEFT JOIN posts_to_tags pt ON pt.tag_id=t.id GROUP BY t.id ORDER BY post_count DESC,t.id",
        "projects"=>r#"SELECT id,name,description,url,repo_url,cover_image,tech_stack,year,featured,visible,"order" FROM projects ORDER BY "order",year DESC,id DESC"#,
        "videos"=>r#"SELECT * FROM videos ORDER BY "order",created_at DESC"#,
        "albums"=>r#"SELECT a.id,a.slug,a.title,a.description,a.cover_image,a.visible,a."order",count(p.id) photo_count
          FROM albums a LEFT JOIN photos p ON p.album_id=a.id GROUP BY a.id ORDER BY a."order",a.created_at DESC"#,
        "socials"=>r#"SELECT * FROM social_links ORDER BY "order",id"#,
        "links"=>r#"SELECT * FROM friend_links ORDER BY status,"order",id"#,
        "timeline"=>"SELECT id,title,occurred_at,description FROM timeline_entries ORDER BY occurred_at DESC,id DESC",
        "toolbox"=>return Ok(camel(sqlx::query_scalar(r#"
          SELECT jsonb_build_object(
          'categories',COALESCE((SELECT jsonb_agg(c) FROM (SELECT id,name,"order" FROM tool_categories ORDER BY "order",id) c),'[]'),
          'tools',COALESCE((SELECT jsonb_agg(t) FROM (SELECT id,category_id,name,"order" FROM tools ORDER BY "order",id) t),'[]'))"#)
          .fetch_one(db).await?)),
        _ =>return Err(Error::not_found())
    };
    let sql = format!("SELECT COALESCE(jsonb_agg(r),'[]') FROM ({query}) r");
    Ok(camel(sqlx::query_scalar(&sql).fetch_one(db).await?))
}

pub async fn detail(db: &PgPool, kind: &str, id: i32) -> Result<Value> {
    let query = match kind {
        "posts" => {
            r#"SELECT to_jsonb(p) || jsonb_build_object(
          'tags',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) ORDER BY t.id)
            FROM posts_to_tags pt JOIN tags t ON pt.tag_id=t.id WHERE pt.post_id=p.id),'[]'),
          'extra_covers',COALESCE((SELECT jsonb_agg(jsonb_build_object('url',url,'width',width,'height',height) ORDER BY "order") FROM post_covers WHERE post_id=p.id),'[]'))
          FROM posts p WHERE p.id=$1"#
        }
        "albums" => {
            r#"SELECT to_jsonb(a) || jsonb_build_object('photos',COALESCE(
          (SELECT jsonb_agg(p ORDER BY p."order",p.taken_at DESC,p.id) FROM photos p WHERE p.album_id=a.id),'[]'))
          FROM albums a WHERE a.id=$1"#
        }
        _ => return Err(Error::not_found()),
    };
    let row = sqlx::query_scalar(query)
        .bind(id)
        .fetch_optional(db)
        .await?
        .ok_or_else(Error::not_found)?;
    Ok(camel(row))
}

pub fn paging(kind: &str, q: &Params) -> Result<(i64, i64)> {
    let (default, max) = match kind {
        "media" => (120, 200),
        "comments" => (50, 200),
        _ => (20, 100),
    };
    let arg = |k: &str, d: i64| max_posit(q.get(k).map(String::as_str), d);
    let page = arg("page", 1)?;
    let limit = arg("limit", default)?;
    if limit > max || page > 1_000_000 {
        return Err(bad("分页参数不合法"));
    }
    Ok((page, limit))
}

fn max_posit(v: Option<&str>, default: i64) -> Result<i64> {
    match v {
        None => Ok(default),
        Some(s) => s
            .parse()
            .ok()
            .filter(|n| *n > 0)
            .ok_or_else(|| bad("分页参数不合法")),
    }
}

pub async fn paged(s: &AppState, kind: &str, q: &Params, modules: Modules) -> Result<Value> {
    let (page, limit) = paging(kind, q)?;
    let st = q.get("status").map_or("", String::as_str);
    let search = q.get("search").map_or("", String::as_str).trim();
    if search.chars().count() > 100 {
        return Err(bad("搜索关键词过长"));
    }
    if !st.is_empty()
        && !matches!(
            (kind, st),
            ("posts", "published" | "draft") | ("comments", "pending" | "approved" | "spam")
        )
    {
        return Err(bad("状态不合法"));
    }
    let (projection, table, order) = match kind {
        "posts" => (
            "p.id,p.title,p.slug,p.status,p.featured,p.views,p.published_at,p.updated_at,c.name category_name,c.color category_color",
            "posts p LEFT JOIN categories c ON c.id=p.category_id WHERE ($1::text='' OR p.status::text=$1)
            AND ($2::text='' OR p.title ILIKE '%'||$2||'%' OR p.slug ILIKE '%'||$2||'%')",
            "p.updated_at DESC,p.id DESC",
        ),
        "comments" if modules.comments() => (
            "c.id,c.post_id,p.title post_title,p.slug post_slug,c.author_name,c.author_email,c.author_website,c.content,c.status,c.is_author,c.created_at",
            "comments c LEFT JOIN posts p ON p.id=c.post_id WHERE ($1::text='' OR c.status::text=$1)
            AND ($2::text='' OR c.author_name ILIKE '%'||$2||'%' OR c.author_email ILIKE '%'||$2||'%'
                OR c.content ILIKE '%'||$2||'%' OR c.author_email_hash=$3)",
            "c.created_at DESC,c.id DESC",
        ),
        "media" => ("*", "media", "created_at DESC,id DESC"),
        "users" => (
            "u.id,u.email,u.name,u.avatar,u.bio,u.role,u.last_login_at,u.created_at",
            "users u WHERE ($2::text='' OR u.name ILIKE '%'||$2||'%' OR u.email ILIKE '%'||$2||'%')",
            "u.created_at DESC,u.id DESC",
        ),
        _ => return Err(Error::not_found()),
    };
    // 参数类型在 CTE 统一声明，以便搜索、分页复用同一条查询。
    let sql = format!(
        "WITH input AS (SELECT $1::text,$2::text,$3::text)
        SELECT jsonb_build_object('items',COALESCE((SELECT jsonb_agg(r) FROM (
          SELECT {projection} FROM {table} ORDER BY {order} LIMIT $4 OFFSET $5) r),'[]'),
        'total',(SELECT count(*) FROM {table}))"
    );
    let hash = if kind == "comments" {
        crate::account::email_hash(search)
    } else {
        String::new()
    };
    let mut out = camel(
        sqlx::query_scalar(&sql)
            .bind(st)
            .bind(search)
            .bind(hash)
            .bind(limit)
            .bind((page - 1) * limit)
            .fetch_one(&s.db)
            .await?,
    );
    if kind == "comments"
        && let Some(items) = out["items"].as_array_mut()
    {
        for row in items {
            row["authorEmail"] = json!(crate::account::decrypt_email(text(row, "authorEmail")));
        }
    }
    if kind == "users"
        && modules.comments()
        && let Some(items) = out["items"].as_array_mut()
        && !items.is_empty()
    {
        let ids = items
            .iter()
            .filter_map(|item| i32::try_from(num(item, "id")).ok())
            .collect();
        if let Some(counts) =
            aggregate::optional(s, Module::Comments, Aggregate::UserCommentCounts(ids)).await
        {
            for row in items {
                row["commentCount"] = json!(num(&counts, &num(row, "id").to_string()));
            }
        }
    }
    Ok(out)
}
