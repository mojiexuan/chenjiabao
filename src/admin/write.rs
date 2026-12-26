use super::*;
use crate::account::{delete_object, email_hash, encrypt_email};
use validate::*;

pub async fn reply(db: &PgPool, user: &Value, b: &Value) -> Result<(i32, i32)> {
    let email = text(user, "email");
    let mut tx = db.begin().await?;
    let (id, post_id) = sqlx::query_as("INSERT INTO comments(post_id,parent_id,author_name,author_email,author_email_hash,content,status,is_author)
        SELECT post_id,id,$3,$4,$5,$6,'approved',true FROM comments WHERE id=$2 AND post_id=$1 RETURNING id,post_id")
        .bind(id(&b["postId"])?).bind(id(&b["parentId"])?).bind(text(user,"name").chars().take(60).collect::<String>())
        .bind(encrypt_email(email)).bind(email_hash(email)).bind(string(b,"content",2000,true)?)
        .fetch_optional(&mut *tx).await?.ok_or_else(Error::not_found)?;
    Event::CommentCreated {
        id,
        post_id,
        approved: true,
    }
    .commit(tx)
    .await?;
    Ok((id, post_id))
}

pub async fn patch(db: &PgPool, kind: &str, record: i32, b: &Value) -> Result<Value> {
    match kind {
        "videos" => {
            let res = sqlx::query("UPDATE videos SET visible=$2 WHERE id=$1")
                .bind(record)
                .bind(flag(b, "visible", true)?)
                .execute(db)
                .await?;
            if res.rows_affected() == 0 {
                return Err(Error::not_found());
            }
            Ok(json!({"ok":true}))
        }
        "users" => {
            let name = string(b, "name", 100, true)?;
            let user: Value = sqlx::query_scalar(
                "UPDATE users SET name=$2 WHERE id=$1 RETURNING jsonb_build_object('id',id,'name',name)",
            )
            .bind(record)
            .bind(name)
            .fetch_optional(db)
            .await?
            .ok_or_else(Error::not_found)?;
            Ok(json!({"ok":true,"user":user}))
        }
        "photos" => {
            let caption = b
                .get("caption")
                .map(|_| string(b, "caption", 300, false))
                .transpose()?;
            let location = b
                .get("location")
                .map(|_| string(b, "location", 120, false))
                .transpose()?;
            sqlx::query("UPDATE photos SET caption=NULLIF(coalesce($2,caption),''),location=NULLIF(coalesce($3,location),'') WHERE id=$1 RETURNING id")
                .bind(record).bind(caption).bind(location).fetch_one(db).await?;
            Ok(json!({"ok":true}))
        }
        "comments" | "links" => {
            let status = text(b, "status");
            let query = match (kind, status) {
                ("comments", "approved" | "pending" | "spam") => {
                    "UPDATE comments SET status=$2::comment_status WHERE id=$1"
                }
                ("links", "approved" | "pending" | "rejected") => {
                    "UPDATE friend_links SET status=$2::link_status WHERE id=$1"
                }
                _ => return Err(bad("不支持该状态")),
            };
            let res = sqlx::query(query)
                .bind(record)
                .bind(status)
                .execute(db)
                .await?;
            if res.rows_affected() == 0 {
                return Err(Error::not_found());
            }
            Ok(json!({"ok":true,"status":status}))
        }
        _ => Err(Error::not_found()),
    }
}

pub async fn bulk(db: &PgPool, kind: &str, b: &Value) -> Result<Value> {
    let list = rows(&b["ids"]);
    if !(1..=100).contains(&list.len()) {
        return Err(bad("一次仅可操作 1–100 项"));
    }
    let ids = list.iter().map(id).collect::<Result<Vec<_>>>()?;
    let sql = match (kind, text(b, "action")) {
        ("comments", "delete") => "DELETE FROM comments WHERE id=ANY($1)",
        ("comments", "approve") => "UPDATE comments SET status='approved' WHERE id=ANY($1)",
        ("comments", "pending") => "UPDATE comments SET status='pending' WHERE id=ANY($1)",
        ("comments", "spam") => "UPDATE comments SET status='spam' WHERE id=ANY($1)",
        ("posts", "delete") => "DELETE FROM posts WHERE id=ANY($1)",
        ("posts", "publish") => {
            "UPDATE posts SET status='published',published_at=coalesce(published_at,now()),updated_at=now() WHERE id=ANY($1)"
        }
        ("posts", "draft") => {
            "UPDATE posts SET status='draft',published_at=NULL,updated_at=now() WHERE id=ANY($1)"
        }
        ("posts", "feature") => "UPDATE posts SET featured=true,updated_at=now() WHERE id=ANY($1)",
        ("posts", "unfeature") => {
            "UPDATE posts SET featured=false,updated_at=now() WHERE id=ANY($1)"
        }
        _ => return Err(bad("不支持这个操作")),
    };
    let mut tx = db.begin().await?;
    let res = sqlx::query(sql).bind(&ids).execute(&mut *tx).await?;
    if res.rows_affected() > 0 {
        Event::AdminChanged {
            resource: kind,
            id: None,
        }
        .commit(tx)
        .await?;
    } else {
        tx.commit().await?;
    }
    Ok(json!({"ok":true,"affected":res.rows_affected()}))
}

pub async fn photos(db: &PgPool, album: i32, b: &Value) -> Result<Value> {
    let items = rows(&b["items"]);
    if !(1..=60).contains(&items.len()) {
        return Err(bad("一次可添加 1–60 张照片"));
    }
    let mut data = vec![];
    for item in items {
        data.push(json!({"url":url(item,"url",true)?,"width":int(&item["width"],1,20000)?,
            "height":int(&item["height"],1,20000)?,"caption":optional(string(item,"caption",300,false)?),
            "location":optional(string(item,"location",120,false)?)}));
    }
    let mut tx = db.begin().await?;
    sqlx::query("SELECT id FROM albums WHERE id=$1 FOR UPDATE")
        .bind(album)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(Error::not_found)?;
    sqlx::query(
        r#"INSERT INTO photos(album_id,url,width,height,caption,location,"order")
        SELECT $1,p->>'url',(p->>'width')::int,(p->>'height')::int,p->>'caption',p->>'location',
        (SELECT COALESCE(max("order"),-1) FROM photos WHERE album_id=$1)+i::int
        FROM jsonb_array_elements($2) WITH ORDINALITY x(p,i)"#,
    )
    .bind(album)
    .bind(Value::Array(data))
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(json!({"ok":true,"added":items.len()}))
}

pub async fn remove(db: &PgPool, kind: &str, record: i32, user: &Value) -> Result<Value> {
    match kind {
        "users" => {
            if num(user, "id") == i64::from(record) {
                return Err(bad("不能删除当前登录的账号"));
            }
            let res = sqlx::query("DELETE FROM users WHERE id=$1 AND role<>'super_admin'")
                .bind(record)
                .execute(db)
                .await?;
            if res.rows_affected() == 0 {
                if sqlx::query("SELECT 1 FROM users WHERE id=$1")
                    .bind(record)
                    .fetch_optional(db)
                    .await?
                    .is_some()
                {
                    return Err(Error::new(StatusCode::FORBIDDEN, "不能删除超级管理员"));
                }
                return Err(Error::not_found());
            }
        }
        "posts" => {
            let mut tx = db.begin().await?;
            let slug: String = sqlx::query_scalar("DELETE FROM posts WHERE id=$1 RETURNING slug")
                .bind(record)
                .fetch_optional(&mut *tx)
                .await?
                .ok_or_else(Error::not_found)?;
            Event::AdminChanged {
                resource: "posts",
                id: Some(record),
            }
            .commit(tx)
            .await?;
            return Ok(json!({"ok":true,"slug":slug}));
        }
        "albums" | "photos" | "media" => {
            let mut tx = db.begin().await?;
            let mut files: Vec<String> = Vec::new();
            let sql = match kind {
                "albums" => {
                    files = sqlx::query_scalar("SELECT url FROM photos WHERE album_id=$1")
                        .bind(record)
                        .fetch_all(&mut *tx)
                        .await?;
                    "DELETE FROM albums WHERE id=$1 RETURNING cover_image"
                }
                "photos" => "DELETE FROM photos WHERE id=$1 RETURNING url",
                _ => "DELETE FROM media WHERE id=$1 RETURNING key",
            };
            let single: Option<String> = sqlx::query_scalar(sql)
                .bind(record)
                .fetch_optional(&mut *tx)
                .await?
                .ok_or_else(Error::not_found)?;
            files.extend(single);
            tx.commit().await?;
            files.sort();
            files.dedup();
            crate::plugins::business::defer_cleanup(&mut files);
            for key in files {
                if delete_object(&key).await.is_err() {
                    tracing::warn!("部分媒体文件清理失败");
                }
            }
        }
        "categories" => {
            let mut tx = db.begin().await?;
            sqlx::query("SELECT 1 FROM categories WHERE id=$1 FOR UPDATE")
                .bind(record)
                .fetch_one(&mut *tx)
                .await?;
            let n: i64 = sqlx::query_scalar("SELECT count(*) FROM posts WHERE category_id=$1")
                .bind(record)
                .fetch_one(&mut *tx)
                .await?;
            if n != 0 {
                return Err(conflict(&format!(
                    "还有 {n} 篇文章在这个分类下，先移走再删"
                )));
            }
            sqlx::query("DELETE FROM categories WHERE id=$1")
                .bind(record)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
        }
        _ => {
            let table = fields::table(kind)?;
            let res = sqlx::query(&format!("DELETE FROM {table} WHERE id=$1"))
                .bind(record)
                .execute(db)
                .await?;
            if res.rows_affected() == 0 {
                return Err(Error::not_found());
            }
        }
    }
    Ok(json!({"ok":true}))
}

pub async fn settings(db: &PgPool, b: &Value) -> Result<Value> {
    let mut patch = json!({});
    for (key, limit) in [
        ("siteName", 60),
        ("siteDescription", 300),
        ("siteUrl", 200),
        ("siteKeywords", 300),
        ("authorName", 60),
        ("authorBio", 500),
        ("heroMotto", 100),
        ("heroIntro", 500),
        ("aboutIntro", 500),
        ("aboutPreface", 4000),
        ("defaultOgImage", 500),
        ("footerTagline", 300),
        ("footerText", 200),
        ("icpNumber", 60),
        ("icpUrl", 200),
        ("policeNumber", 60),
        ("policeUrl", 200),
        ("notifyEmail", 191),
        ("analyticsScript", 4000),
    ] {
        if b.get(key).is_none() {
            continue;
        }
        let value = string(b, key, limit, key == "siteName")?;
        if matches!(key, "siteUrl" | "defaultOgImage" | "icpUrl" | "policeUrl") {
            url(b, key, false)?;
        }
        if key == "notifyEmail" && !value.is_empty() && value.parse::<lettre::Address>().is_err() {
            return Err(bad("邮箱格式不对"));
        }
        patch[key] = json!(value);
    }
    for key in [
        "commentsEnabled",
        "commentsRequireApproval",
        "linkApplyEnabled",
    ] {
        if b.get(key).is_some() {
            patch[key] = json!(if flag(b, key, false)? { "1" } else { "0" });
        }
    }
    sqlx::query(
        "INSERT INTO site_settings(key,value) SELECT key,value FROM jsonb_each_text($1)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .bind(patch)
    .execute(db)
    .await?;
    Ok(json!({"ok":true}))
}
