use super::{
    crypto::{digest, ip_hash},
    forms, limited, oss, user_id,
};
use crate::{AppState, Context, Error, Result};
use axum::{
    Extension, Json,
    body::Bytes,
    extract::{Path, Query, State},
    http::HeaderMap,
    response::Response,
};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Filters {
    pub tab: String,
    pub page: Option<i64>,
    pub per_page: Option<i64>,
    pub saved: Option<String>,
}

pub(super) async fn get_profile(s: &AppState, ctx: &Context) -> Result<Value> {
    sqlx::query_scalar(
        r#"SELECT json_build_object('id',id,'email',email,'name',name,'avatar',avatar,'role',role,
            'bio',bio,'createdAt',created_at,'lastLoginAt',last_login_at) FROM users WHERE id=$1"#,
    )
    .bind(user_id(ctx)?)
    .fetch_optional(&s.db)
    .await?
    .ok_or_else(Error::not_found)
}

pub async fn profile(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Json<Value>> {
    Ok(Json(get_profile(&s, &ctx).await?))
}

pub async fn save(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response> {
    let id = user_id(&ctx)?;
    let data = forms::parse(&headers, &body)?;
    let name = forms::string(&data, "name", 1, 30, "昵称应为 1 到 30 个字")?;
    let bio = forms::string(&data, "bio", 0, 200, "简介最多 200 个字")?;
    let avatar = forms::link(&data, "avatar", 500, false)?;
    if !s
        .allow(
            &format!("profile:{id}:{}", ip_hash(&ctx.ip, &s.secret)),
            10,
            600,
        )
        .await
    {
        return Err(limited("改得太频繁了，稍后再试"));
    }
    let user: Value = sqlx::query_scalar(
        "UPDATE users SET name=$2,bio=NULLIF($3,''),avatar=$4 WHERE id=$1 RETURNING
            json_build_object('id',id,'email',email,'name',name,'avatar',avatar,'role',role)",
    )
    .bind(id)
    .bind(name)
    .bind(bio)
    .bind(avatar)
    .fetch_optional(&s.db)
    .await?
    .ok_or_else(Error::not_found)?;
    // 用户可以自行填写头像 URL，不能以其为依据回收媒体库或他人上传的对象。
    if let Some(old) = ctx
        .user
        .as_ref()
        .and_then(|u| u["avatar"].as_str())
        .filter(|old| Some(*old) != avatar)
    {
        let old = old.to_owned();
        tokio::spawn(async move {
            oss::drop_old_avatar(id, &old).await;
        });
    }
    Ok(forms::respond(
        &headers,
        json!({"ok":true,"user":user}),
        "/me?saved=1",
    ))
}

pub async fn sessions(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
) -> Result<Json<Value>> {
    Ok(Json(json!({"sessions": get_sessions(&s, &ctx).await?})))
}

pub(super) async fn get_sessions(s: &AppState, ctx: &Context) -> Result<Vec<Value>> {
    let token_hash = digest(ctx.token.as_deref().unwrap_or(""));
    Ok(sqlx::query_scalar(
        "SELECT json_build_object('id',id,'current',token_hash=$2,'userAgent',user_agent,
            'lastSeenAt',last_seen_at,'expiresAt',expires_at,'createdAt',created_at)
         FROM sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now()
         ORDER BY last_seen_at DESC",
    )
    .bind(user_id(ctx)?)
    .bind(token_hash)
    .fetch_all(&s.db)
    .await?)
}

pub async fn revoke(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    Path(raw): Path<String>,
    headers: HeaderMap,
) -> Result<Response> {
    let id = forms::id(&json!(raw))?;
    let rows = sqlx::query(
        "UPDATE sessions SET revoked_at=now()
            WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now()",
    )
    .bind(id)
    .bind(user_id(&ctx)?)
    .execute(&s.db)
    .await?;
    if rows.rows_affected() == 0 {
        return Err(Error::not_found());
    }
    Ok(forms::respond(
        &headers,
        json!({"ok":true}),
        "/me?tab=devices",
    ))
}

pub async fn comments(
    State(s): State<AppState>,
    Extension(ctx): Extension<Context>,
    Query(filters): Query<Filters>,
) -> Result<Json<Value>> {
    Ok(Json(get_comments(&s, &ctx, &filters).await?))
}

pub(super) async fn get_comments(s: &AppState, ctx: &Context, query: &Filters) -> Result<Value> {
    let page = query.page.unwrap_or(1);
    let per_page = query.per_page.unwrap_or(10);
    if !(1..=10000).contains(&page) || !(1..=50).contains(&per_page) {
        return Err(Error::bad_request("分页参数不合法"));
    }
    let id = user_id(ctx)?;
    let (items, total) = tokio::try_join!(
        sqlx::query_scalar::<_,Value>(
            "SELECT json_build_object('id',c.id,'content',c.content,'status',c.status,
                'createdAt',c.created_at,'postSlug',p.slug,'postTitle',p.title,'postStatus',p.status)
             FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.user_id=$1
             ORDER BY c.created_at DESC,c.id DESC LIMIT $2 OFFSET $3"
        ).bind(id).bind(per_page).bind((page-1)*per_page).fetch_all(&s.db),
        sqlx::query_scalar::<_,i64>("SELECT count(*) FROM comments WHERE user_id=$1").bind(id).fetch_one(&s.db)
    )?;
    Ok(
        json!({"items":items,"page":page,"perPage":per_page,"total":total,
              "totalPages":((total+per_page-1)/per_page).max(1)}),
    )
}
