use crate::{AppState, Error, Result};
use serde_json::{Value, json};

async fn rows(s: &AppState, query: &str) -> Result<Value> {
    let sql = format!("SELECT coalesce(jsonb_agg(q),'[]') FROM ({query}) q");
    Ok(sqlx::query_scalar(&sql).fetch_one(&s.db).await?)
}
const PROJECTS: &str = r#"SELECT id,name,description,url,repo_url "repoUrl",cover_image "coverImage",tech_stack "techStack",year,featured FROM projects WHERE visible"#;
pub async fn list(s: &AppState, resource: &str) -> Result<Value> {
    let sql= match resource{
        "featured"=>format!(r#"{PROJECTS} AND featured ORDER BY "order",year DESC,id DESC LIMIT 3"#),
        "projects"=>format!(r#"{PROJECTS} ORDER BY featured DESC,"order",year DESC,id DESC LIMIT 100"#),
        "links"=>r#"SELECT id,name,url,avatar,description FROM friend_links WHERE status='approved' ORDER BY "order",id"#.into(),
        "videos"=>r#"SELECT id,slug,title,description,provider,video_url "videoUrl",thumbnail,duration,published_at "publishedAt" FROM videos WHERE visible ORDER BY "order",published_at DESC"#.into(),
        "timeline"=>r#"SELECT id,occurred_at "occurredAt",title,description FROM timeline_entries ORDER BY occurred_at DESC,id DESC"#.into(),
        "socials"=>r#"SELECT id,platform,label,url,icon FROM social_links WHERE visible ORDER BY "order",id"#.into(),
        "toolbox"=>r#"SELECT c.id,c.name,jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) ORDER BY t."order",t.id) tools
        FROM tool_categories c JOIN tools t ON t.category_id=c.id GROUP BY c.id ORDER BY c."order",c.id"#.into(),
        "categories"=>format!(r#"SELECT c.id,c.name,c.description,c.slug,c.color,count(p.id) "postCount" FROM categories c
         LEFT JOIN posts p ON p.category_id=c.id AND {} GROUP BY c.id ORDER BY c."order", c.id"#,super::posts::LIVE),
        "tags"=>format!(r#"SELECT t.name,t.slug,count(p.id) "postCount" FROM tags t LEFT JOIN posts_to_tags pt ON pt.tag_id=t.id
          LEFT JOIN posts p ON p.id=pt.post_id AND {} GROUP BY t.id ORDER BY count(p.id) DESC,t.id"#,super::posts::LIVE),
        "albums"=>r#"SELECT a.id,a.slug,a.title,a.description,a.cover_image "coverImage",count(p.id) "photoCount"
         FROM albums a LEFT JOIN photos p ON p.album_id=a.id WHERE a.visible GROUP BY a.id ORDER BY a."order",a.created_at DESC"#.into(),
        "photos"=>r#"SELECT p.id,p.url,p.width,p.height,p.caption,p.location,p.taken_at "takenAt"
         FROM photos p JOIN albums a ON a.id=p.album_id AND a.visible ORDER BY p.taken_at DESC,p.id DESC LIMIT 48"#.into(),
        _=>return Err(Error::not_found())
    };
    rows(s, &sql).await
}

pub async fn taxonomy(s: &AppState) -> Result<Value> {
    let (categories, tags) = tokio::try_join!(list(s, "categories"), list(s, "tags"))?;
    Ok(json!({"categories":categories,"tags":tags}))
}
pub async fn gallery(s: &AppState) -> Result<Value> {
    let (albums, photos) = tokio::try_join!(list(s, "albums"), list(s, "photos"))?;
    Ok(json!({"albums":albums,"photos":photos}))
}
pub async fn album(s: &AppState, slug: &str) -> Result<Value> {
    Ok(sqlx::query_scalar(r#"SELECT jsonb_build_object('id',a.id,'slug',a.slug,'title',a.title,
    'description',a.description,'coverImage',a.cover_image,'photos',coalesce((SELECT jsonb_agg(
    jsonb_build_object('id',id,'url',url,'width',width,'height',height,'caption',caption,'location',location,'takenAt',taken_at)
    ORDER BY "order",taken_at DESC,id DESC) FROM photos WHERE album_id=a.id),'[]')) FROM albums a WHERE a.visible AND a.slug=$1"#)
    .bind(slug).fetch_one(&s.db).await?)
}
pub async fn search(db: &sqlx::PgPool, q: &str) -> Result<Value> {
    let sql=format!("SELECT jsonb_build_object(
        'posts',coalesce((SELECT jsonb_agg(x) FROM (SELECT slug,title,excerpt FROM posts p WHERE {} AND
            (title ILIKE $1 OR excerpt ILIKE $1) ORDER BY published_at DESC LIMIT 5) x),'[]'),
        'videos',coalesce((SELECT jsonb_agg(x) FROM (SELECT slug,title FROM videos WHERE visible AND title ILIKE $1 ORDER BY published_at DESC LIMIT 5) x),'[]'),
        'albums',coalesce((SELECT jsonb_agg(x) FROM (SELECT slug,title FROM albums WHERE visible AND title ILIKE $1 ORDER BY id LIMIT 5) x),'[]'))",super::posts::LIVE);
    Ok(sqlx::query_scalar(&sql)
        .bind(format!("%{q}%"))
        .fetch_one(db)
        .await?)
}
