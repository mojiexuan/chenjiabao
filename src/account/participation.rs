use super::{crypto::ip_hash, email_hash, encrypt_email, forms, limited, mail};
use crate::{AppState, Context, Error, Result, esc, kernel::Event};
use axum::{
    Extension,
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Response,
};
use serde_json::{Value, json};

fn validate(ctx: &Context, key: &str, message: &str, body: &Value) -> Result<()> {
    if ctx.settings[key].as_bool() != Some(true) {
        return Err(Error::new(StatusCode::FORBIDDEN, message));
    }
    if body.get("nickname").is_some_and(|x| x.as_str() != Some("")) {
        return Err(Error::bad_request("提交被拒绝"));
    }
    Ok(())
}

pub async fn comment(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response> {
    let data = forms::parse(&headers, &body)?;
    validate(&ctx, "commentsEnabled", "评论功能已关闭", &data)?;
    let post_id = forms::id(&data["postId"])?;
    let parent_id = match &data["parentId"] {
        Value::Null => None,
        Value::String(v) if v.is_empty() => None,
        id => Some(forms::id(id)?),
    };
    let text = forms::string(&data, "content", 2, 2000, "内容应为 2 到 2000 个字")?;
    let website = forms::link(&data, "authorWebsite", 300, false)?;
    let (name, email, user_id, author) = if let Some(user) = &ctx.user {
        let name: String = user["name"]
            .as_str()
            .unwrap_or("")
            .chars()
            .take(60)
            .collect();
        let email = user["email"].as_str().unwrap_or_default().to_owned();
        (
            name,
            email,
            Some(super::user_id(&ctx)?),
            user["role"] == "super_admin",
        )
    } else {
        let name = forms::string(&data, "authorName", 1, 30, "请填写昵称")?.to_owned();
        (name, forms::email(&data, "authorEmail")?, None, false)
    };
    let ip = ip_hash(&ctx.ip, &s.secret);
    if !s.allow(&format!("comment:{ip}"), 3, 60).await {
        return Err(limited("评论太频繁了，等一分钟再试"));
    }

    let mut tx = s.db.begin().await?;
    let (title,slug):(String,String) = sqlx::query_as(
        "SELECT title,slug FROM posts WHERE id=$1 AND status='published' AND published_at<=now() FOR SHARE")
        .bind(post_id).fetch_optional(&mut *tx).await?.ok_or_else(Error::not_found)?;
    if let Some(parent) = parent_id {
        let approved = sqlx::query(
            "SELECT id FROM comments WHERE id=$1 AND post_id=$2 AND status='approved' FOR SHARE",
        )
        .bind(parent)
        .bind(post_id)
        .fetch_optional(&mut *tx)
        .await?;
        if approved.is_none() {
            return Err(Error::bad_request("回复的评论不存在"));
        }
    }
    let publish = author || ctx.settings["commentsRequireApproval"].as_bool() == Some(false);
    let status = if publish { "approved" } else { "pending" };
    let id: i32 = sqlx::query_scalar(
        "INSERT INTO comments(post_id,parent_id,user_id,author_name,author_email,author_email_hash,
            author_website,content,status,is_author,ip_hash,user_agent)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::comment_status,$10,$11,$12) RETURNING id",
    )
    .bind(post_id)
    .bind(parent_id)
    .bind(user_id)
    .bind(&name)
    .bind(encrypt_email(&email))
    .bind(email_hash(&email))
    .bind(website)
    .bind(text)
    .bind(status)
    .bind(author)
    .bind(ip)
    .bind(forms::agent(&headers))
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    s.emit(Event::CommentCreated {
        post_id,
        id,
        approved: publish,
    });

    let location = format!("/posts/{slug}#comments");
    if !author {
        let subject = if publish {
            "新评论"
        } else {
            "新评论待审核"
        };
        mail::notify(
            ctx.settings["notifyEmail"].as_str().unwrap_or_default(),
            format!("{subject} · {title}"),
            format!(
                r#"<p><strong>{}</strong> 在《{}》下留下了评论：</p>
                <blockquote style="white-space:pre-wrap">{}</blockquote><p><a href="{}">查看文章</a></p>"#,
                esc(&name),
                esc(&title),
                esc(text),
                esc(&format!("{}{}", ctx.base, location))
            ),
        );
    }
    let message = if publish {
        "评论已发布"
    } else {
        "评论已提交，审核通过后就会显示"
    };
    Ok(forms::respond(
        &headers,
        json!({"ok":true,"message":message}),
        forms::from_path(&location),
    ))
}

pub async fn apply_link(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response> {
    let data = forms::parse(&headers, &body)?;
    validate(&ctx, "linkApplyEnabled", "友链申请已关闭", &data)?;
    let name = forms::string(&data, "name", 1, 50, "站点名称应为 1 到 50 个字")?;
    let url =
        forms::link(&data, "url", 300, true)?.ok_or_else(|| Error::bad_request("链接不能为空"))?;
    let avatar = forms::link(&data, "avatar", 300, false)?;
    let description = forms::string(&data, "description", 2, 120, "介绍应为 2 到 120 个字")?;
    let email = forms::email(&data, "contactEmail")?;
    if !s
        .allow(&format!("link:{}", ip_hash(&ctx.ip, &s.secret)), 2, 600)
        .await
    {
        return Err(limited("提交太频繁了，稍后再试"));
    }
    sqlx::query(
        "INSERT INTO friend_links(name,url,avatar,description,contact_email,status)
        VALUES($1,$2,$3,$4,$5,'pending')",
    )
    .bind(name)
    .bind(url)
    .bind(avatar)
    .bind(description)
    .bind(email)
    .execute(&s.db)
    .await?;
    s.emit(Event::LinkSubmitted);
    mail::notify(
        ctx.settings["notifyEmail"].as_str().unwrap_or_default(),
        format!("新友链申请 · {name}"),
        format!(
            "<p><strong>{}</strong> 申请友链</p><p>{}</p><p>{}</p>",
            esc(name),
            esc(url),
            esc(description)
        ),
    );
    Ok(forms::respond(
        &headers,
        json!({"ok":true,"message":"申请已提交，我会尽快看的"}),
        "/links",
    ))
}
