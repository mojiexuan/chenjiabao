use super::*;
use forms::grid;
use ui::*;

fn section(n: i32, title: &str, body: String) -> String {
    format!(
        r#"<section class="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-[var(--line-strong)] pt-8 first:border-t-0 first:pt-0 lg:grid-cols-12">
      <header class="lg:col-span-3"><p class="index-num">0{n}</p><h2 class="mt-2 font-serif text-xl">{title}</h2></header>
      <div class="min-w-0 space-y-6 lg:col-span-9">{body}</div></section>"#
    )
}

fn hint(input: String, note: &str) -> String {
    format!(r#"<div>{input}<p class="field-hint">{note}</p></div>"#)
}

fn keywords(v: &Value) -> String {
    let chip = |name: &str| {
        format!(
            r#"<button type="button" class="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-page py-1 pl-3 pr-1.5 text-sm" data-keyword><span>{}</span>{}</button>"#,
            esc(name),
            icon("x", "size-3")
        )
    };
    let items: String = text(v, "siteKeywords")
        .split([',', '，'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(chip)
        .collect();
    hint(
        format!(
            r#"<span class="field-label">关键词</span>
        <div class="flex flex-wrap items-center gap-2 rounded-[var(--radius-media)] border border-hairline bg-subtle/40 p-3 transition-colors focus-within:border-[var(--line-strong)]" data-keywords>
          <input type="hidden" name="siteKeywords" value="{}">
          <template>{}</template>{items}
          <input class="min-w-36 flex-1 bg-transparent px-1 py-1 text-sm outline-none placeholder:text-faint" placeholder="输入一个关键词，按 Enter 添加" maxlength="300" aria-label="关键词" data-keyword-input>
          <button type="button" data-add-keyword class="capsule capsule--xs shrink-0 border border-hairline text-xs text-muted hover:text-body" disabled>添加</button>
        </div>"#,
            e(v, "siteKeywords"),
            chip("")
        ),
        "按 Enter 或「添加」逐个加入，点 × 移除，用于页面 meta keywords。",
    )
}

fn flags(v: &Value, modules: Modules) -> String {
    let enabled = |key: &str| v[key] == true || v[key] == "1";
    let mut body = String::from(r#"<div class="ledger">"#);
    for (name, label, note) in [
        (
            "commentsEnabled",
            "开放评论",
            "关掉后前台不显示评论框，接口也会拒绝新评论。已有评论仍然展示。",
        ),
        (
            "commentsRequireApproval",
            "评论需审核",
            "关掉后游客评论直接显示，不再进待审核列表。站长自己的评论一直免审核。",
        ),
        (
            "linkApplyEnabled",
            "开放友链申请",
            "关掉后友链页不显示申请表单，接口也会拒绝提交。",
        ),
    ] {
        if !modules.setting_enabled(name) {
            continue;
        }
        let checked = if enabled(name) { "checked" } else { "" };
        let disabled = if name == "commentsRequireApproval" && !enabled("commentsEnabled") {
            "disabled"
        } else {
            ""
        };
        body += &format!(
            r#"<label class="flex cursor-pointer items-start gap-4 px-2 py-4 transition-colors hover:bg-subtle has-disabled:opacity-50">
            <input type="checkbox" name="{name}" {checked} {disabled} class="mt-0.5 size-4 shrink-0">
            <span><span class="block text-[15px]">{label}</span><span class="field-hint">{note}</span></span>
          </label>"#
        );
    }
    body + "</div>"
}

pub fn render(v: &Value, modules: Modules) -> String {
    let notifications = modules.setting_enabled("notifyEmail");
    let heading = heading(
        "系统",
        "站点设置",
        if notifications {
            "站点信息、备案号、功能开关和统计代码"
        } else {
            "站点信息、备案号和统计代码"
        },
        &(btn(
            "type=button data-reset-settings hidden",
            "放弃修改",
            "",
            "ghost",
        ) + &btn("type=submit form=settings disabled", "保存设置", "save", "")),
    );
    let info = grid(&[
        field(v, "siteName", "站点名称 *", "required maxlength=60"),
        field(
            v,
            "authorName",
            "作者名",
            "maxlength=60 placeholder=留空则用站点名称",
        ),
    ]) + &hint(
        area(v, "siteDescription", "站点描述", "rows=2 maxlength=300"),
        "用于首页口号、RSS 简介，以及没有单独设置描述的页面的 meta description。页脚那段单独在下面「页脚标语」里配。",
    ) + &hint(
        field(
            v,
            "heroMotto",
            "首页格言",
            "maxlength=100 placeholder=留空则不显示",
        ),
        "显示在首页主视觉右上角，适合一句短句。",
    ) + &hint(
        area(
            v,
            "heroIntro",
            "首页引言",
            "rows=3 maxlength=500 placeholder=留空则不显示",
        ),
        "显示在首页大标题下方，可以多行。",
    ) + &area(
        v,
        "authorBio",
        "作者简介",
        "rows=3 maxlength=500 placeholder=留空则用站点描述。显示在关于页顶部。",
    ) + &hint(
        area(
            v,
            "aboutIntro",
            "关于页导语",
            "rows=2 maxlength=500 placeholder=留空则沿用作者简介",
        ),
        "显示在关于页标题下方，可以单独设置更短的导语。",
    ) + &hint(
        area(
            v,
            "aboutPreface",
            "关于页自述正文",
            "rows=8 maxlength=4000 placeholder=关于页「自述」区的正文",
        ),
        "用空行分段，留空则自述区不显示正文。",
    ) + &hint(
        field(
            v,
            "siteUrl",
            "站点地址",
            r#"type="url" maxlength="200" placeholder="https://example.com""#,
        ),
        "canonical、RSS、站点地图都用它。留空则使用环境变量指定的站点地址。",
    ) + &keywords(v);
    let share = format!(
        r#"<p class="text-sm text-muted">文章没设置自己的 OG 图时用这张。建议 1200×630。留空则回退到 /og-default.png。</p>
        <div class="max-w-md">{}</div>"#,
        picture(v, "defaultOgImage", "默认 OG 图")
    );
    let footer = hint(
        area(
            v,
            "footerTagline",
            "页脚标语",
            "rows=2 maxlength=300 placeholder=留空则用站点描述",
        ),
        "显示在页脚站点名下方。和首页口号分开，可以写一句想留给读者的话。",
    ) + &field(
        v,
        "footerText",
        "页脚附加文字",
        r#"maxlength="200" placeholder="用 Rust 构建""#,
    ) + &hint(
        grid(&[
            field(
                v,
                "icpNumber",
                "ICP 备案号",
                "maxlength=60 placeholder=京ICP备12345678号-1",
            ),
            field(v, "icpUrl", "ICP 查询链接", "maxlength=200 type=url"),
            field(
                v,
                "policeNumber",
                "公安备案号",
                r#"maxlength=60 placeholder="京公网安备 11010802000000号""#,
            ),
            field(
                v,
                "policeUrl",
                "公安备案链接",
                "type=url maxlength=200 placeholder=留空则按备案号自动生成",
            ),
        ]),
        "备案号留空就不显示，两条互相独立。公安备案链接留空时，会按备案号里的编号自动指向官方查询页。",
    );
    let notify = if notifications {
        hint(
            field(
                v,
                "notifyEmail",
                "通知邮箱",
                r#"type="email" maxlength="191" placeholder="留空则用环境变量 NOTIFY_EMAIL""#,
            ),
            match (modules.comments(), modules.links()) {
                (true, true) => "新评论和友链申请会发到这个邮箱。",
                (true, false) => "新评论会发到这个邮箱。",
                _ => "友链申请会发到这个邮箱。",
            },
        )
    } else {
        String::new()
    };
    let stats = notify
        + &area(
            v,
            "analyticsScript",
            "统计代码",
            r#"rows="5" maxlength="4000" spellcheck="false" placeholder="粘贴统计服务给的 &lt;script&gt; 片段""#,
        )
        + &format!(
            r#"<div role="note" class="flex gap-3 border-l-2 border-[var(--warn)] py-1 pl-4 text-xs leading-relaxed text-muted">
        {}<p>这段内容会原样插入每个前台页面，在所有访客的浏览器里执行。只粘贴你信得过的来源给的代码。恶意脚本能读取页面内容、篡改链接和收集访客信息。后台页面不注入。</p></div>"#,
            icon("shield-alert", "mt-0.5 size-4 shrink-0 text-[var(--warn)]")
        );
    let sections = [
        section(1, "基本信息", info),
        section(2, "分享图", share),
        section(3, "页脚与备案", footer),
        if notifications {
            section(4, "功能开关", flags(v, modules))
        } else {
            String::new()
        },
        if notifications {
            section(5, "通知与统计", stats)
        } else {
            section(4, "统计", stats)
        },
    ]
    .join("");
    format!(
        r#"{heading}<form id="settings" data-api="settings" data-method="PUT" class="space-y-14 pb-4">{sections}</form>"#
    )
}
