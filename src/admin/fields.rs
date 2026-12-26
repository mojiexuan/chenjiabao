use super::*;
use validate::*;

// 仅对列范围固定的内容实体共享写入逻辑。表名和列名全部来自 match 的静态白名单。
pub fn table(kind: &str) -> Result<&'static str> {
    Ok(match kind {
        "albums" => "albums",
        "videos" => "videos",
        "links" => "friend_links",
        "socials" => "social_links",
        "projects" => "projects",
        "tags" => "tags",
        "categories" => "categories",
        "timeline" => "timeline_entries",
        "tool-categories" => "tool_categories",
        "tools" => "tools",
        "comments" => "comments",
        _ => return Err(Error::not_found()),
    })
}

fn values(kind: &str, b: &Value, create: bool) -> Result<Value> {
    let req = |key, max| string(b, key, max, true);
    let opt = |key, max| string(b, key, max, false).map(optional);
    let order = match b.get("order") {
        Some(v) => int(v, 0, 9999)?,
        None => 0,
    };
    let visible = flag(b, "visible", true)?;
    let name = |max| req("name", max);
    let img = |key| url(b, key, false);
    Ok(match kind {
        "tags" => json!({"name":name(60)?,"slug":slugify(name(60)?)}),
        "categories" => {
            let color = opt("color", 7)?.unwrap_or("#D97757");
            if color.len() != 7
                || !color.starts_with('#')
                || !color[1..].bytes().all(|n| n.is_ascii_hexdigit())
            {
                return Err(bad("颜色格式应为 #RRGGBB"));
            }
            json!({"name":name(100)?,"slug":slug(b,name(100)?)?,"description":opt("description",500)?,"color":color,"order":order})
        }
        "videos" => {
            let title = req("title", 255)?;
            let provider = req("provider", 8)?;
            if !matches!(provider, "bilibili" | "youtube" | "self") {
                return Err(bad("来源不合法"));
            }
            let mut v = json!({"title":title,"slug":slug(b,title)?,"provider":provider,
              "description":opt("description",2000)?,"video_url":video_url(b,provider)?,
              "thumbnail":img("thumbnail")?,"duration":nullable(&b["duration"],0,86400)?,"order":order,"visible":visible});
            if create {
                v["published_at"] = json!(chrono::Utc::now());
            }
            v
        }
        "albums" => {
            let title = req("title", 255)?;
            json!({"title":title,"slug":slug(b,title)?,"description":opt("description",2000)?,
              "cover_image":img("coverImage")?,"visible":visible,"order":order})
        }
        "projects" => {
            let mut tags = vec![];
            for item in opt("techStack", 400)?
                .unwrap_or_default()
                .split([',', '，', '、'])
                .map(str::trim)
            {
                if !item.is_empty() && !tags.contains(&item) {
                    tags.push(item);
                }
                if tags.len() == 8 {
                    break;
                }
            }
            let stack = tags.join(", ");
            if stack.chars().count() > 200 {
                return Err(bad("技术栈太长了"));
            }
            json!({"name":name(100)?,"description":opt("description",300)?,"url":url(b,"url",true)?,
              "repo_url":img("repoUrl")?,"cover_image":img("coverImage")?,"tech_stack":optional(&stack),
              "year":nullable(&b["year"],1990,2100)?,"featured":flag(b,"featured",false)?,"visible":visible,"order":order})
        }
        "links" if create => {
            json!({"name":name(100)?,"url":url(b,"url",true)?,"avatar":img("avatar")?,
            "description":opt("description",300)?,"order":order,"status":"approved"})
        }
        "socials" => {
            json!({"platform":req("platform",60)?,"label":req("label",100)?,"icon":req("icon",60)?,
            "url":checked_url(b,"url",true,true)?,"order":order,"visible":visible})
        }
        "timeline" => json!({"occurred_at":instant(&b["occurredAt"])?,"title":req("title",255)?,
            "description":opt("description",1000)?.unwrap_or_default(),"updated_at":chrono::Utc::now()}),
        "tool-categories" => {
            json!({"name":name(60)?,"order":order,"updated_at":chrono::Utc::now()})
        }
        "tools" => {
            json!({"name":name(100)?,"category_id":id(&b["categoryId"])?,"order":order,"updated_at":chrono::Utc::now()})
        }
        _ => return Err(Error::not_found()),
    })
}

pub async fn save(db: &PgPool, kind: &str, record: Option<i32>, b: &Value) -> Result<Value> {
    let table = table(kind)?;
    let data = values(kind, b, record.is_none())?;
    let keys = data
        .as_object()
        .expect("normalized record")
        .keys()
        .map(|k| format!("\"{k}\""))
        .collect::<Vec<_>>()
        .join(",");
    let selection = format!("SELECT {keys} FROM jsonb_populate_record(NULL::{table},$1::jsonb)");
    if let Some(id) = record {
        let sql = format!("UPDATE {table} SET ({keys})=({selection}) WHERE id=$2");
        let res = sqlx::query(&sql)
            .bind(data)
            .bind(id)
            .execute(db)
            .await
            .map_err(db_error)?;
        if res.rows_affected() == 0 {
            return Err(Error::not_found());
        }
        Ok(json!({"ok":true}))
    } else {
        let sql = format!("INSERT INTO {table} ({keys}) {selection} RETURNING id");
        let id: i32 = sqlx::query_scalar(&sql)
            .bind(data)
            .fetch_one(db)
            .await
            .map_err(db_error)?;
        Ok(json!({"ok":true,"id":id}))
    }
}
