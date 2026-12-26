use crate::{AppState, Error, Result};
use serde_json::{Value, json};

pub(crate) async fn rows(s: &AppState, query: &str) -> Result<Value> {
    let sql = format!("SELECT coalesce(jsonb_agg(q),'[]') FROM ({query}) q");
    Ok(sqlx::query_scalar(&sql).fetch_one(&s.db).await?)
}
const PROJECTS: &str = r#"SELECT id,name,description,url,repo_url "repoUrl",cover_image "coverImage",tech_stack "techStack",year,featured FROM projects WHERE visible"#;
pub async fn list(s: &AppState, resource: &str) -> Result<Value> {
    let sql= match resource{
        "featured"=>format!(r#"{PROJECTS} AND featured ORDER BY "order",year DESC,id DESC LIMIT 3"#),
        "projects"=>format!(r#"{PROJECTS} ORDER BY featured DESC,"order",year DESC,id DESC LIMIT 100"#),
        "videos"=>r#"SELECT id,slug,title,description,provider,video_url "videoUrl",thumbnail,duration,published_at "publishedAt" FROM videos WHERE visible ORDER BY "order",published_at DESC"#.into(),
        "timeline"=>r#"SELECT id,occurred_at "occurredAt",title,description FROM timeline_entries ORDER BY occurred_at DESC,id DESC"#.into(),
        "socials"=>r#"SELECT id,platform,label,url,icon FROM social_links WHERE visible ORDER BY "order",id"#.into(),
        "categories"=>format!(r#"SELECT c.id,c.name,c.description,c.slug,c.color,count(p.id) "postCount" FROM categories c
         LEFT JOIN posts p ON p.category_id=c.id AND {} GROUP BY c.id ORDER BY c."order", c.id"#,super::posts::LIVE),
        "tags"=>format!(r#"SELECT t.name,t.slug,count(p.id) "postCount" FROM tags t LEFT JOIN posts_to_tags pt ON pt.tag_id=t.id
          LEFT JOIN posts p ON p.id=pt.post_id AND {} GROUP BY t.id ORDER BY count(p.id) DESC,t.id"#,super::posts::LIVE),
        _=>return Err(Error::not_found())
    };
    rows(s, &sql).await
}

pub async fn taxonomy(s: &AppState) -> Result<Value> {
    let (categories, tags) = tokio::try_join!(list(s, "categories"), list(s, "tags"))?;
    Ok(json!({"categories":categories,"tags":tags}))
}

fn search_sql(albums: &str) -> String {
    format!("SELECT jsonb_build_object(
        'posts',coalesce((SELECT jsonb_agg(x) FROM (SELECT slug,title,excerpt FROM posts p WHERE {} AND
            (title ILIKE $1 OR excerpt ILIKE $1) ORDER BY published_at DESC LIMIT 5) x),'[]'),
        'videos',coalesce((SELECT jsonb_agg(x) FROM (SELECT slug,title FROM videos WHERE visible AND title ILIKE $1 ORDER BY published_at DESC LIMIT 5) x),'[]'),
        'albums',{albums})", super::posts::LIVE)
}

pub async fn search<const GALLERY: bool>(db: &sqlx::PgPool, q: &str) -> Result<Value> {
    use std::sync::LazyLock;
    static ALL: LazyLock<String> = LazyLock::new(|| search_sql(crate::plugins::gallery::SEARCH));
    static WITHOUT_ALBUMS: LazyLock<String> = LazyLock::new(|| search_sql("'[]'::jsonb"));
    let sql = if GALLERY { &*ALL } else { &*WITHOUT_ALBUMS };
    Ok(sqlx::query_scalar(sql)
        .bind(format!("%{q}%"))
        .fetch_one(db)
        .await?)
}
