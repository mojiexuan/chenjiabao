use super::*;
use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use validate::*;

fn reading_time(content: &str) -> i32 {
    let mut han = 0usize;
    let mut words = 0usize;
    let mut in_word = false;
    for c in content.chars() {
        if ('一'..='龥').contains(&c) {
            han += 1;
        } else if c.is_whitespace() {
            in_word = false;
        } else if !in_word {
            words += 1;
            in_word = true;
        }
    }
    (han + 2 * words).div_ceil(400).max(1) as i32
}

fn excerpt(md: &str) -> String {
    static CLEAN: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?m)(?s:\x60\x60\x60.*?\x60\x60\x60)|!\[.*?\]\(.*?\)|^[ \t]*(?:#{1,6}|>)[ \t]+[^\n]*|^[ \t]*[-*+][ \t]+|[*_\x60~]").unwrap()
    });
    static LINK: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"\[([^\]\n]*)\]\([^\)\n]*\)").unwrap());
    let plain = CLEAN.replace_all(md, "");
    let plain = LINK.replace_all(&plain, "$1");
    let first = plain
        .trim()
        .lines()
        .take_while(|line| !line.trim().is_empty());
    let mut chars = first
        .flat_map(str::split_whitespace)
        .flat_map(|word| word.chars().chain(std::iter::once(' ')));
    let mut out: String = chars.by_ref().take(150).collect();
    if chars.any(|c| c != ' ') {
        out.push('…')
    } else if out.ends_with(' ') {
        out.pop();
    }
    out
}

async fn unique_slug(
    db: &mut PgConnection,
    base: &str,
    tag: bool,
    skip: Option<i32>,
) -> Result<String> {
    // Limit duplicate-title resolution to one database round trip.
    let table = if tag { "tags" } else { "posts" };
    let sql = format!("SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM {table} WHERE slug=$1::text AND id IS DISTINCT FROM $2
        ) THEN $1::text ELSE (SELECT candidate FROM (
        SELECT n,$1||'-'||n AS candidate FROM generate_series(2,100) n
        ) choices WHERE NOT EXISTS(SELECT 1 FROM {table} WHERE slug=candidate AND id IS DISTINCT FROM $2)
        ORDER BY n LIMIT 1) END");
    let available = sqlx::query_scalar::<_, Option<String>>(&sql)
        .bind(base)
        .bind(skip)
        .fetch_one(db)
        .await?;
    Ok(available.unwrap_or_else(|| format!("{base}-{}", Utc::now().timestamp_millis())))
}

async fn sync_tags(db: &mut PgConnection, post: i32, input: &str) -> Result<()> {
    let mut names = Vec::new();
    for name in input.split([',', '，']).map(str::trim) {
        if name.chars().count() > 60 {
            return Err(bad("单个标签最多 60 个字"));
        }
        if !name.is_empty() && !names.contains(&name) && names.len() < 12 {
            names.push(name);
        }
    }
    sqlx::query("DELETE FROM posts_to_tags WHERE post_id=$1")
        .bind(post)
        .execute(&mut *db)
        .await?;
    if names.is_empty() {
        return Ok(());
    }
    let existing: Vec<(String, i32)> =
        sqlx::query_as("SELECT name,id FROM tags WHERE name=ANY($1)")
            .bind(&names)
            .fetch_all(&mut *db)
            .await?;
    let mut ids = Vec::with_capacity(names.len());
    for name in names {
        if let Some((_, id)) = existing.iter().find(|(n, _)| n == name) {
            ids.push(*id);
            continue;
        }
        let slug = unique_slug(db, &slugify(name), true, None).await?;
        let id: i32 = sqlx::query_scalar(
            "INSERT INTO tags(name,slug) VALUES ($1,$2)
             ON CONFLICT(name) DO UPDATE SET name=excluded.name RETURNING id",
        )
        .bind(name)
        .bind(slug)
        .fetch_one(&mut *db)
        .await
        .map_err(db_error)?;
        ids.push(id);
    }
    sqlx::query("INSERT INTO posts_to_tags(post_id,tag_id) SELECT $1,unnest($2::int[])")
        .bind(post)
        .bind(ids)
        .execute(db)
        .await?;
    Ok(())
}

async fn sync_covers(db: &mut PgConnection, post: i32, b: &Value) -> Result<()> {
    let covers = match b.get("extraCovers") {
        None => &[][..],
        Some(Value::Array(a)) if a.len() <= 8 => a.as_slice(),
        _ => return Err(bad("附加封面最多 8 张")),
    };
    sqlx::query("DELETE FROM post_covers WHERE post_id=$1")
        .bind(post)
        .execute(&mut *db)
        .await?;
    if covers.is_empty() {
        return Ok(());
    }
    let mut items = Vec::with_capacity(covers.len());
    for c in covers {
        items.push(
            json!({"url":url(c,"url",true)?,"width":nullable(&c["width"],1,20000)?,
            "height":nullable(&c["height"],1,20000)?}),
        );
    }
    sqlx::query(
        r#"INSERT INTO post_covers(post_id,url,width,height,"order")
        SELECT $1,p->>'url',(p->>'width')::int,(p->>'height')::int,i::int-1
        FROM jsonb_array_elements($2) WITH ORDINALITY x(p,i)"#,
    )
    .bind(post)
    .bind(Value::Array(items))
    .execute(db)
    .await?;
    Ok(())
}

pub async fn save(db: &PgPool, record: Option<i32>, b: &Value) -> Result<Value> {
    let title = string(b, "title", 255, true)?;
    let content = b["content"]
        .as_str()
        .filter(|s| !s.is_empty() && s.chars().count() <= 2_000_000 && !s.contains('\0'))
        .ok_or_else(|| bad("请检查正文内容"))?;
    let status = text(b, "status");
    if !matches!(status, "published" | "draft") {
        return Err(bad("状态只能是草稿或发布"));
    }
    let desired = slug(b, title)?;
    let supplied = string(b, "excerpt", 500, false)?;
    let summary = optional(supplied)
        .map(str::to_owned)
        .unwrap_or_else(|| excerpt(content));
    let reading = reading_time(content);
    let date = if b["publishedAt"].is_null() || b["publishedAt"] == "" {
        None
    } else {
        Some(instant(&b["publishedAt"])?)
    };
    let mut tx = db.begin().await?;
    let (previous, first): (String, Option<DateTime<Utc>>) = if let Some(id) = record {
        sqlx::query_as("SELECT slug,published_at FROM posts WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(Error::not_found)?
    } else {
        (String::new(), None)
    };
    let published = (status == "published").then(|| date.or(first).unwrap_or_else(Utc::now));
    let slug = if previous == desired {
        desired
    } else {
        unique_slug(&mut tx, &desired, false, record).await?
    };
    let sql = if record.is_some() {
        "UPDATE posts SET title=$1,slug=$2,excerpt=$3,content=$4,cover_image=$5,status=$6::post_status,
         featured=$7,category_id=$8,published_at=$9,reading_time=$10,seo_title=$11,seo_description=$12,og_image=$13,
         updated_at=now() WHERE id=$14 RETURNING id"
    } else {
        "INSERT INTO posts(title,slug,excerpt,content,cover_image,status,featured,category_id,published_at,reading_time,
         seo_title,seo_description,og_image) VALUES ($1,$2,$3,$4,$5,$6::post_status,$7,$8,$9,$10,$11,$12,$13) RETURNING id"
    };
    let mut q = sqlx::query_scalar::<_, i32>(sql)
        .bind(title)
        .bind(&slug)
        .bind(summary)
        .bind(content)
        .bind(url(b, "coverImage", false)?)
        .bind(status)
        .bind(flag(b, "featured", false)?)
        .bind(nullable(&b["categoryId"], 1, i32::MAX)?)
        .bind(published)
        .bind(reading)
        .bind(optional(string(b, "seoTitle", 255, false)?))
        .bind(optional(string(b, "seoDescription", 500, false)?))
        .bind(url(b, "ogImage", false)?);
    if let Some(id) = record {
        q = q.bind(id);
    }
    let post = q.fetch_one(&mut *tx).await.map_err(db_error)?;
    sync_tags(&mut tx, post, string(b, "tagNames", 500, false)?).await?;
    sync_covers(&mut tx, post, b).await?;
    Event::AdminChanged {
        resource: "posts",
        id: Some(post),
    }
    .commit(tx)
    .await?;
    Ok(if record.is_some() {
        json!({"ok":true,"slug":slug,"previousSlug":previous})
    } else {
        json!({"ok":true,"id":post,"slug":slug})
    })
}

pub async fn toggle(db: &PgPool, id: i32, b: &Value) -> Result<Value> {
    let sql=match text(b,"field"){
        "featured"=>"UPDATE posts SET featured=NOT featured WHERE id=$1
            RETURNING jsonb_build_object('ok',true,'featured',featured)",
        "status"=>"UPDATE posts SET status=CASE WHEN status='published' THEN 'draft'::post_status ELSE 'published'::post_status END,
            published_at=CASE WHEN status='published' THEN NULL ELSE COALESCE(published_at,now()) END
            WHERE id=$1 RETURNING jsonb_build_object('ok',true,'status',status)",
        _=>return Err(bad("未知字段")),
    };
    let mut tx = db.begin().await?;
    let result = sqlx::query_scalar(sql)
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(Error::not_found)?;
    Event::AdminChanged {
        resource: "posts",
        id: Some(id),
    }
    .commit(tx)
    .await?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn excerpt_keeps_prose_and_link_text() {
        let body =
            "## 一节\n\n> 引用\n\n第一行  [链接](https://example.org/)\n**第二行**\n\n第三行";
        assert_eq!(excerpt(body), "第一行 链接 第二行");
        assert_eq!(excerpt(&"中".repeat(150)), "中".repeat(150));
        assert_eq!(excerpt(&"中".repeat(200)), "中".repeat(150) + "…");
    }
    #[test]
    fn reading_time_counts_chinese_and_english() {
        assert_eq!(reading_time(&"汉".repeat(400)), 1);
        assert_eq!(reading_time(&"word ".repeat(201)), 2);
    }
}
