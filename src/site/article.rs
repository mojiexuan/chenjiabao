use super::*;
use crate::kernel::{Article, Slot};
use std::sync::LazyLock;

mod heading;
use heading::{contents, hero};

fn author(ctx: &Context) -> String {
    let name = ctx
        .settings
        .fallback("authorName", ctx.settings.text("siteName"));
    if name.is_empty() {
        return String::new();
    }
    let socials = if ctx.socials.list().is_empty() {
        String::new()
    } else {
        format!(r#"<div class="mt-4">{}</div>"#, social_row(ctx, true))
    };
    format!(
        r#"<aside class="grid grid-cols-1 gap-6 border-y border-[var(--line-strong)] py-8 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-8" aria-label="作者信息">
<div class="flex items-center gap-4">{}<div><p class="eyebrow">作者 / Author</p><p class="mt-1.5 font-hand text-[1.75rem] leading-none">{}</p></div></div>
<div class="sm:border-l sm:border-[var(--line)] sm:pl-8">{}{socials}</div></aside>"#,
        seal(ctx.settings.text("siteName"), "size-14"),
        esc(name),
        if_text(
            ctx.settings.text("authorBio"),
            "text-[15px] leading-relaxed text-muted"
        )
    )
}

fn adjacent(data: &V) -> String {
    let mut items = String::new();
    for key in ["prev", "next"] {
        let item = &data[key];
        if item.is_null() {
            continue;
        }
        let (class, label) = if key == "prev" {
            (
                "sm:pr-8",
                format!(
                    "{}上一篇",
                    icon(
                        "arrow-left",
                        "size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-x-1"
                    )
                ),
            )
        } else {
            (
                "text-right max-sm:border-t max-sm:border-[var(--line)] sm:col-start-2 sm:border-l sm:border-[var(--line)] sm:pl-8",
                format!(
                    "下一篇{}",
                    icon(
                        "arrow-right",
                        "size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
                    )
                ),
            )
        };
        let _ = write!(
            items,
            r#"<a href="/posts/{}" class="group py-6 {class}"><p class="eyebrow inline-flex items-center gap-2">{label}</p><p class="mt-3 line-clamp-2 font-serif text-lg leading-snug"><span class="link-line">{}</span></p></a>"#,
            slug(item),
            item.html("title")
        );
    }
    if items.is_empty() {
        return items;
    }
    format!(
        r#"<nav aria-label="上下篇" class="grid grid-cols-1 border-b border-hairline sm:grid-cols-2">{items}</nav>"#
    )
}

fn share(post: &V, url: &str) -> String {
    let mut tags = String::new();
    for t in post["tags"].list() {
        let _ = write!(
            tags,
            r#"<li><a href="/tags/{}" class="capsule capsule--xs bg-subtle text-[13px] text-muted transition-colors hover:bg-[var(--fg)] hover:text-[var(--bg)]"><span class="mr-0.5 opacity-50">#</span>{}</a></li>"#,
            slug(t),
            t.html("name")
        );
    }
    if !tags.is_empty() {
        tags = format!(r#"<ul class="flex flex-wrap gap-1.5" aria-label="标签">{tags}</ul>"#);
    }
    let weibo = format!(
        "https://service.weibo.com/share/share.php?url={}&amp;title={}",
        encode(url),
        encode(post.text("title"))
    );
    let copy = "capsule capsule--md border border-[var(--line-strong)] text-xs text-muted transition-colors duration-300 hover:border-[var(--fg)] hover:bg-[var(--fg)] hover:text-[var(--bg)] disabled:cursor-wait disabled:opacity-50";
    let class = "grid size-10 place-items-center rounded-full border border-[var(--line-strong)] text-muted transition-colors duration-300 hover:border-[var(--fg)] hover:bg-[var(--fg)] hover:text-[var(--bg)]";
    format!(
        r#"{tags}<div class="flex flex-wrap items-center gap-6">
<div class="flex items-center gap-2" data-export="/api/posts/{}/export"><span class="eyebrow mr-2">导出</span>
<button type="button" data-copy="markdown" title="复制 Markdown" aria-label="复制 Markdown" class="{copy}">{}Markdown</button>
<button type="button" data-copy="llm" title="复制给 LLM" aria-label="复制给 LLM" class="{copy}">{}LLM</button></div>
<div class="flex items-center gap-2" data-share="{}"><span class="eyebrow mr-2">分享</span>
<button type="button" data-native-share hidden aria-label="分享" class="{class}">{}</button>
<button type="button" data-copy="link" aria-label="复制链接" class="{class}">{}{}</button>
<a href="{weibo}" target="_blank" rel="noopener nofollow" aria-label="分享到微博" class="{class}">{}</a></div></div>"#,
        slug(post),
        icon("file-code-2", "size-4"),
        icon("bot", "size-4"),
        esc(url),
        icon("share-2", "size-4"),
        icon("link", "size-4"),
        icon("check", "size-4 copy-ok"),
        icon("message-circle", "size-4")
    )
}

fn related(items: &[V], theme: &crate::themes::Theme) -> String {
    if items.is_empty() {
        return String::new();
    }
    let plugin = theme.attr(r#" data-plugin="article.related""#);
    let cards = items
        .iter()
        .map(|item| cards::post(item, false, false, true))
        .collect::<String>();
    format!(
        r#"<section{plugin} class="container-page pt-16 md:pt-24">{}<div class="grid grid-cols-1 gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">{cards}</div></section>"#,
        section(0, "Related", "接着读", "", "")
    )
}

pub(crate) fn copy_buttons(label: &str) -> [String; 2] {
    let label = esc(label);
    let title = if label == crate::plugins::options::COPY.default {
        String::new()
    } else {
        format!(r#" title="{label}""#)
    };
    ["", r#" data-plugin="article.copy-code""#].map(|attr| {
        format!(
            r#"<button type="button" data-copy="code" class="code-copy"{attr} aria-label="{label}"{title}>{}{}</button></pre>"#,
            icon("copy", "size-4"),
            icon("check", "size-4 copy-ok")
        )
    })
}

pub(crate) fn code_copy(view: &Article<'_>, prose: &str) -> Option<String> {
    static DEFAULTS: LazyLock<[String; 2]> =
        LazyLock::new(|| copy_buttons(crate::plugins::options::COPY.default));
    prose.contains("</pre>").then(|| {
        let buttons = view
            .options
            .copy_buttons
            .as_ref()
            .unwrap_or_else(|| LazyLock::force(&DEFAULTS));
        prose.replace("</pre>", &buttons[usize::from(!view.theme.is_default())])
    })
}

pub(crate) fn recommendations(view: &Article<'_>) -> String {
    let count = view.options.related_limit().min(view.related.len());
    related(&view.related[..count], view.theme)
}

pub async fn show(
    State(state): State<AppState>,
    Extension(ctx): Extension<Context>,
    Path(key): Path<String>,
    OriginalUri(uri): OriginalUri,
) -> Result<Response> {
    let path = format!("/posts/{}", encode(&key));
    let data = content::get(&state, &ctx, &format!("/api{path}"), "").await?;
    if data["post"].is_null() {
        return Err(Error::not_found());
    }
    let post = &data["post"];
    let comments =
        crate::plugins::business::article(&state, &ctx, &data, uri.query().unwrap_or_default());
    let (comments, extension) = if let Some(plan) = &state.packages.articles {
        let (comments, extension) = tokio::join!(
            comments,
            plan.render(&state, &ctx.settings, post.text("title"), &path)
        );
        (comments?, extension)
    } else {
        (comments.await?, None)
    };
    let view = Article {
        theme: ctx.theme,
        options: &ctx.options,
        post,
        related: data["related"].list(),
        canonical: &format!("{}{path}", ctx.base),
    };
    let share = state.extensions.article.share(&view, |v| {
        extension
            .as_ref()
            .filter(|blocks| !blocks.share.is_empty())
            .map_or_else(|| share(v.post, v.canonical), |blocks| blocks.share.clone())
    });
    let blocks = hot::Blocks {
        share: &share,
        comments: &comments,
        before: extension.as_ref().map_or("", |b| b.before.as_str()),
        after: extension.as_ref().map_or("", |b| b.after.as_str()),
        tail: extension.as_ref().map_or("", |b| b.tail.as_str()),
    };
    hot::render(&state, &ctx, &uri, &[&data], blocks, |ctx, blocks| {
        render(&state, ctx, &path, &data, blocks)
    })
}

fn render(
    state: &AppState,
    ctx: &Context,
    path: &str,
    data: &V,
    blocks: hot::Blocks<'_>,
) -> Result<String> {
    let post = &data["post"];
    let (toc, drawer) = contents(data["toc"].list());
    let view = Article {
        theme: ctx.theme,
        options: &ctx.options,
        post,
        related: data["related"].list(),
        canonical: &format!("{}{path}", ctx.base),
    };
    let extensions = &state.extensions.article;
    let mut before = extensions.render(Slot::BeforeContent, &view);
    let mut after = extensions.render(Slot::AfterContent, &view);
    let mut tail = extensions.render(Slot::AfterArticle, &view);
    before.push_str(blocks.before);
    after.push_str(blocks.after);
    tail.push_str(blocks.tail);
    let body = (ctx.theme.article)(&crate::themes::Article {
        back: &icon(
            "arrow-left",
            "size-4 transition-transform duration-300 group-hover:-translate-x-0.5",
        ),
        title: &post.html("title"),
        hero: &hero(post),
        before_content: &before,
        prose: &extensions.filter(&view, data.text("html")),
        after_content: &after,
        share: blocks.share,
        author: &author(ctx),
        adjacent: &adjacent(&data["adjacent"]),
        comments: blocks.comments,
        toc: &toc,
        after_article: &tail,
        drawer: &drawer,
        top: &icon("arrow-up", "size-4"),
    });
    seo::post(ctx, path, post).html(&body)
}
