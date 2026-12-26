use super::*;

pub(super) struct Page<'a> {
    ctx: &'a Context,
    path: &'a str,
    title: String,
    description: &'a str,
    image: &'a str,
    pub page: i64,
    pub noindex: bool,
    article: Option<&'a V>,
    schema: Vec<V>,
}

pub fn absolute(base: &str, src: &str) -> String {
    if src.starts_with("https://") || src.starts_with("http://") {
        src.to_owned()
    } else {
        format!("{base}/{}", src.trim_start_matches('/'))
    }
}

impl<'a> Page<'a> {
    pub fn new(
        ctx: &'a Context,
        path: &'a str,
        title: impl Into<String>,
        description: &'a str,
    ) -> Self {
        Self {
            ctx,
            path,
            title: title.into(),
            description,
            image: "",
            page: 1,
            noindex: false,
            article: None,
            schema: vec![],
        }
    }
    pub fn image(mut self, src: &'a str) -> Self {
        self.image = src;
        self
    }
    pub fn article(mut self, post: &'a V) -> Self {
        self.article = Some(post);
        self
    }
    pub fn schema(mut self, data: V) -> Self {
        self.schema.push(data);
        self
    }

    // Public listing workers render only the shareable portion. The host
    // applies the current visitor's shell, nonce, CSRF field and settings.
    pub fn listing(self, body: String) -> axum::Json<V> {
        axum::Json(json!({"title":self.title, "description":self.description,
            "schema":self.schema,"body":body}))
    }

    pub fn render(self, body: &str) -> Response {
        use axum::response::IntoResponse;
        self.html(body).map(Html).into_response()
    }

    pub fn html(self, body: &str) -> Result<String> {
        let settings = &self.ctx.settings;
        let mut title = self.title;
        let mut canonical = format!("{}{}", self.ctx.base, self.path);
        if self.page > 1 {
            let _ = write!(title, " · 第 {} 页", self.page);
            let _ = write!(canonical, "?page={}", self.page);
        }
        let desc = if self.description.is_empty() {
            settings.text("siteDescription")
        } else {
            self.description
        };
        let src = if !self.image.is_empty() || self.article.is_some() {
            self.image
        } else {
            settings.text("defaultOgImage")
        };
        let image = if src.is_empty() {
            self.article
                .map(|article| format!("{}/og/posts/{}.png", self.ctx.base, slug(article)))
                .unwrap_or_else(|| format!("{}/og/default.png", self.ctx.base))
        } else {
            absolute(&self.ctx.base, src)
        };
        let mut head = format!(r#"<link rel="canonical" href="{}">"#, esc(&canonical));
        let author = settings.fallback("authorName", settings.text("siteName"));
        let robots = if self.noindex {
            "noindex, follow"
        } else {
            "index, follow, max-image-preview:large"
        };
        let kind = if self.article.is_some() {
            "article"
        } else {
            "website"
        };
        for (key, value) in [
            ("description", desc),
            ("keywords", settings.text("siteKeywords")),
            ("author", author),
            ("robots", robots),
            ("og:site_name", settings.text("siteName")),
            ("og:type", kind),
            ("og:title", &title),
            ("og:description", desc),
            ("og:url", &canonical),
            ("og:locale", "zh_CN"),
            ("og:image", &image),
            ("og:image:alt", &title),
            ("twitter:card", "summary_large_image"),
            ("twitter:title", &title),
            ("twitter:description", desc),
            ("twitter:image", &image),
        ] {
            if value.is_empty() {
                continue;
            }
            let attr = if key.starts_with("og:") {
                "property"
            } else {
                "name"
            };
            let _ = write!(head, r#"<meta {attr}="{key}" content="{}">"#, esc(value));
        }
        if src.is_empty() {
            head.push_str(r#"<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">"#);
        }
        if let Some(post) = self.article {
            let _ = write!(
                head,
                r#"<meta property="article:published_time" content="{}"><meta property="article:modified_time" content="{}">"#,
                post.html("publishedAt"),
                post.html("updatedAt")
            );
        }
        for schema in self.schema {
            let encoded = schema.to_string().replace('<', "\\u003c");
            let _ = write!(
                head,
                r#"<script type="application/ld+json" nonce="{}">{encoded}</script>"#,
                esc(&self.ctx.nonce)
            );
        }
        if self.path != "/" {
            let _ = write!(title, " · {}", settings.text("siteName"));
        }
        crate::pages::document(
            self.ctx,
            &title,
            &head,
            &shell(self.ctx, self.path, body),
            crate::Layout::Site,
        )
    }
}

pub(super) fn post<'a>(ctx: &'a Context, path: &'a str, p: &'a V) -> Page<'a> {
    let base = &ctx.base;
    let title = p.fallback("seoTitle", p.text("title"));
    let desc = p.fallback("seoDescription", p.text("excerpt"));
    let image = p.fallback("ogImage", p.text("coverImage"));
    let author = ctx
        .settings
        .fallback("authorName", ctx.settings.text("siteName"));
    let share = if image.is_empty() {
        format!("{base}/og/posts/{}.png", slug(p))
    } else {
        absolute(base, image)
    };
    let tags = p["tags"]
        .list()
        .iter()
        .map(|t| t.text("name"))
        .collect::<Vec<_>>()
        .join(", ");
    let mut crumbs = vec![
        json!({"@type":"ListItem","position":1,"name":"首页","item":base}),
        json!({"@type":"ListItem","position":2,"name":"文章","item":format!("{base}/posts")}),
    ];
    if !p["category"].is_null() {
        crumbs.push(json!({"@type":"ListItem","position":3,"name":p["category"]["name"],"item":format!("{base}/categories/{}",slug(&p["category"]))}));
    }
    crumbs.push(json!({"@type":"ListItem","position":crumbs.len()+1,"name":p["title"]}));
    Page::new(ctx,path,title,desc).article(p).image(image).schema(json!({
        "@context":"https://schema.org","@type":"BlogPosting","headline":p["title"],"description":desc,"image":share,
        "datePublished":p["publishedAt"],"dateModified":p["updatedAt"],"author":{"@type":"Person","name":author,"url":format!("{base}/about")},
        "publisher":{"@type":"Organization","name":ctx.settings["siteName"],"logo":{"@type":"ImageObject","url":format!("{base}/favicon.ico")}},
        "isPartOf":{"@type":"WebSite","name":ctx.settings["siteName"],"url":base},
        "inLanguage":"zh-CN","mainEntityOfPage":format!("{base}{path}"),"articleSection":p["category"]["name"],"keywords":tags
    })).schema(json!({"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":crumbs}))
}
