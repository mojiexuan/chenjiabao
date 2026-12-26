use super::*;
use ui::*;

pub fn editing<'a>(items: &'a Value, q: &Params) -> Result<Option<&'a Value>> {
    if let Some(raw) = q.get("edit") {
        let id = id_of(raw)?;
        let v = rows(items)
            .iter()
            .find(|v| num(v, "id") == i64::from(id))
            .ok_or_else(Error::not_found)?;
        Ok(Some(v))
    } else {
        Ok(None)
    }
}

pub fn grid(parts: &[String]) -> String {
    format!(
        r#"<div class="grid grid-cols-1 gap-6 sm:grid-cols-2">{}</div>"#,
        parts.join("")
    )
}

pub fn order(v: &Value) -> String {
    field(
        v,
        "order",
        "排序",
        r#"type="number" min="0" max="9999" required"#,
    )
}

pub fn fields(kind: &str, v: &Value) -> String {
    let title = || field(v, "title", "标题 *", "required maxlength=255");
    let name = || field(v, "name", "名称 *", "required maxlength=100");
    let slug = || field(v, "slug", "URL slug（留空自动生成）", "maxlength=191");
    let desc = |label, n| area(v, "description", label, &format!("rows=2 maxlength={n}"));
    let url = || {
        field(
            v,
            "url",
            "链接 *",
            r#"type="url" required maxlength="500" placeholder="https://example.com""#,
        )
    };
    let visible = || check(v, "visible", "前台显示");
    match kind {
        "categories" => {
            grid(&[
                name(),
                slug(),
                field(v, "color", "主题色", "type=color"),
                order(v),
            ]) + &desc("描述", 500)
        }
        "albums" => {
            grid(&[title(), slug()])
                + &desc("描述", 2000)
                + &grid(&[order(v), visible()])
                + &picture(v, "coverImage", "封面图")
        }
        "videos" => {
            grid(&[
                title(),
                slug(),
                select(
                    v,
                    "provider",
                    "来源 *",
                    &[
                        ("bilibili", "哔哩哔哩"),
                        ("youtube", "YouTube"),
                        ("self", "自托管"),
                    ],
                ),
                field(
                    v,
                    "videoUrl",
                    "视频链接或 ID *",
                    r#"required maxlength="500" placeholder="BV1xx411c7mD 或完整链接""#,
                ),
                field(
                    v,
                    "duration",
                    "时长（秒，选填）",
                    "type=number min=0 max=86400",
                ),
                order(v),
            ]) + &desc("简介", 2000)
                + &picture(v, "thumbnail", "封面图")
                + &visible()
        }
        "links" => {
            grid(&[
                name(),
                url(),
                field(v, "avatar", "头像地址", "type=url maxlength=500"),
                order(v),
            ]) + &desc("简介", 300)
        }
        "projects" => {
            grid(&[
                name(),
                field(v, "year", "年份", "type=number min=1990 max=2100"),
                url(),
                field(
                    v,
                    "repoUrl",
                    "仓库地址",
                    r#"type="url" maxlength="500" placeholder="https://github.com/yourname/project""#,
                ),
            ]) + &desc("简介", 300)
                + &grid(&[
                    field(
                        v,
                        "techStack",
                        "技术栈（逗号分隔）",
                        r#"maxlength="200" placeholder="Rust, PostgreSQL, Redis""#,
                    ),
                    order(v),
                ])
                + &picture(v, "coverImage", "封面图（4:3）")
                + &grid(&[check(v, "featured", "精选"), visible()])
        }
        "socials" => {
            let icons = [
                "github",
                "twitter",
                "x",
                "youtube",
                "bilibili",
                "instagram",
                "mail",
                "wechat",
                "weibo",
                "telegram",
                "zhihu",
                "juejin",
                "linkedin",
                "rss",
            ];
            let mut options: Vec<_> = icons.into_iter().map(|k| (k, k)).collect();
            let current = text(v, "icon");
            if !current.is_empty() && !icons.contains(&current) {
                options.push((current, current));
            }
            grid(&[
                field(
                    v,
                    "platform",
                    "平台标识 *",
                    "required placeholder=github maxlength=60",
                ),
                field(
                    v,
                    "label",
                    "显示名称 *",
                    "required placeholder=GitHub maxlength=100",
                ),
                field(
                    v,
                    "url",
                    "链接 *",
                    r#"required type="url" maxlength="500" placeholder="https://github.com/yourname""#,
                ),
                select(v, "icon", "图标", &options),
                order(v),
            ]) + &visible()
        }
        "timeline" => {
            let t = json!({"occurredAt":date(text(v,"occurredAt"),"%Y-%m-%dT%H:%M:%S")});
            grid(&[
                field(
                    &t,
                    "occurredAt",
                    "时间 *",
                    "type=datetime-local step=1 required",
                ),
                field(
                    v,
                    "title",
                    "标题 *",
                    "required maxlength=255 placeholder=例如：开始写博客",
                ),
            ]) + &area(
                v,
                "description",
                "描述",
                "rows=3 maxlength=1000 placeholder=这一段时间发生了什么",
            )
        }
        _ => String::new(),
    }
}

pub fn panel(kind: &str, existing: Option<&Value>, label: &str) -> String {
    let empty = json!({"color":"#D97757","order":0,"occurredAt":chrono::Utc::now()});
    let v = existing.unwrap_or(&empty);
    let (method, path, submit, hide, cancel) = if existing.is_some() {
        (
            "PUT",
            format!("{kind}/{}", num(v, "id")),
            "保存修改",
            "",
            format!(
                r#"<a href="/admin/{kind}" class="icon-btn" aria-label="取消">{}</a>"#,
                icon16("x")
            ),
        )
    } else {
        (
            "POST",
            kind.to_string(),
            if matches!(kind, "albums" | "categories") {
                "创建"
            } else {
                "添加"
            },
            "hidden",
            action("data-reveal=edit", "取消", "x"),
        )
    };
    let destination = if kind == "albums" {
        "/admin/albums/{id}".to_string()
    } else {
        format!("/admin/{kind}")
    };
    format!(
        r#"<div class="panel mb-10 scroll-mt-24" id="edit" {hide}>
        <div class="mb-6 flex items-center justify-between">
            <p class="eyebrow">{label}</p>{cancel}
        </div>
        <form data-api="{path}" data-method="{method}" data-redirect="{destination}" class="space-y-6">
          {}{}
        </form>
    </div>"#,
        fields(kind, v),
        btn("type=submit", submit, "save", "sm")
    )
}
