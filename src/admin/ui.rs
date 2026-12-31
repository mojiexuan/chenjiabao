use super::*;
use chrono::DateTime;

pub fn e(v: &Value, k: &str) -> String {
    esc(text(v, k))
}
pub fn date(value: &str, fmt: &str) -> String {
    DateTime::parse_from_rfc3339(value)
        .map(|t| {
            (t.naive_utc() + chrono::Duration::hours(8))
                .format(fmt)
                .to_string()
        })
        .unwrap_or_default()
}
pub fn icon16(name: &str) -> String {
    icon(name, "size-4")
}
pub fn active(yes: bool) -> &'static str {
    if yes { r#" aria-current="page""# } else { "" }
}
pub fn status(s: &str) -> String {
    let (color, label) = match s {
        "approved" => ("status-ok", "已通过"),
        "rejected" => ("status-bad", "已拒绝"),
        "pending" => ("status-wait", "待审核"),
        "spam" => ("status-bad", "垃圾"),
        "published" => ("status-ok", "已发布"),
        "draft" => ("status-off", "草稿"),
        "visible" => ("status-ok", "显示中"),
        _ => ("status-off", "已隐藏"),
    };
    format!(r#"<span class="status {color}">{label}</span>"#)
}
pub fn avatar(v: &Value) -> String {
    let src = e(v, "avatar");
    if !src.is_empty() {
        return format!(
            r#"<img class="size-9 shrink-0 rounded-full object-cover" src="{src}" loading="lazy" alt="">"#
        );
    }
    let name = text(v, "name").trim().chars().next().unwrap_or('?');
    let tone = text(v, "name")
        .chars()
        .fold(0u32, |sum, ch| (sum + ch as u32) % 9973);
    format!(
        r#"<span class="grid size-9 shrink-0 place-items-center rounded-full text-xs font-medium text-white" style="background:var(--avatar-{})">{}</span>"#,
        tone % 6 + 1,
        esc(&name.to_uppercase().to_string())
    )
}

pub fn heading(group: &str, title: &str, desc: &str, actions: &str) -> String {
    format!(
        r#"<div class="mb-10 flex flex-wrap items-end justify-between gap-x-6 gap-y-5 border-b border-[var(--line-strong)] pb-6 md:mb-12">
      <div class="min-w-0">
      <p class="eyebrow flex items-center gap-3"><span class="size-1.5 rounded-full bg-accent" aria-hidden="true"></span>{group}</p>
      <h1 class="mt-4 font-serif text-[clamp(1.875rem,3vw,2.5rem)] leading-tight">{}</h1>
      <p class="mt-3 max-w-xl text-sm leading-relaxed text-muted">{}</p>
      </div><div class="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div></div>"#,
        esc(title),
        esc(desc)
    )
}

pub fn blank(icon_name: &str, label: &str, actions: &str) -> String {
    format!(
        r#"<div class="ledger-empty">
        <span class="mx-auto grid size-12 place-items-center rounded-full border border-[var(--line-strong)] text-faint">{}</span>
        <p class="mt-4">{label}</p>{actions}</div>"#,
        icon(icon_name, "size-5")
    )
}
pub fn btn(attrs: &str, label: &str, icon_name: &str, variant: &str) -> String {
    let svg = if icon_name.is_empty() {
        String::new()
    } else {
        icon16(icon_name)
    };
    let tag = if attrs.starts_with("href=") {
        "a"
    } else {
        "button"
    };
    let size = if variant.split_whitespace().any(|s| s == "sm") {
        "capsule--xs text-[13px]"
    } else {
        "capsule--md text-sm"
    };
    format!(
        r#"<{tag} {attrs} class="adm-button capsule font-medium transition-colors active:scale-[0.97] {size} {variant}">{svg}{label}</{tag}>"#
    )
}

pub fn action(attrs: &str, label: &str, symbol: &str) -> String {
    format!(
        r#"<button type="button" {attrs} aria-label="{label}" title="{label}" class="icon-btn">{}</button>"#,
        icon16(symbol)
    )
}
pub fn delete(kind: &str, id: i64) -> String {
    format!(
        r#"<button type="button" class="icon-btn icon-btn-danger" data-delete="{kind}/{id}" aria-label="删除" title="删除">{}</button>"#,
        icon("trash-2", "size-3.5")
    )
}
pub fn field(v: &Value, key: &str, label: &str, attrs: &str) -> String {
    let val = if v[key].is_number() {
        v[key].to_string()
    } else {
        e(v, key)
    };
    format!(
        r#"<label class="block"><span class="field-label">{label}</span><input class="field" name="{key}" value="{val}" {attrs}></label>"#
    )
}

pub fn area(v: &Value, key: &str, label: &str, attrs: &str) -> String {
    format!(
        r#"<label class="block"><span class="field-label">{label}</span><textarea class="field" name="{key}" {attrs}>{}</textarea></label>"#,
        e(v, key)
    )
}
pub fn check(v: &Value, key: &str, label: &str) -> String {
    let checked = if v[key].as_bool().unwrap_or(key == "visible") {
        "checked"
    } else {
        ""
    };
    format!(
        r#"<label class="flex items-center gap-2.5 text-sm"><input name="{key}" type="checkbox" class="size-4" {checked}>{label}</label>"#
    )
}
pub fn select(v: &Value, key: &str, label: &str, opts: &[(&str, &str)]) -> String {
    let choices: String = opts
        .iter()
        .map(|(opt, label)| {
            let selected = if text(v, key) == *opt { "selected" } else { "" };
            format!(
                r#"<option value="{}" {selected}>{}</option>"#,
                esc(opt),
                esc(label)
            )
        })
        .collect();
    format!(
        r#"<label class="block"><span class="field-label">{label}</span><select class="field" name="{key}">{choices}</select></label>"#
    )
}
pub fn picture(v: &Value, key: &str, label: &str) -> String {
    let val = e(v, key);
    let aspect = if label.contains("4:3") {
        "aspect-[4/3]"
    } else {
        "aspect-[16/9]"
    };
    let (hidden, show, src) = if val.is_empty() {
        ("hidden", "", "".into())
    } else {
        ("", "hidden", format!(r#"src="{val}""#))
    };
    format!(
        r#"<div data-picture class="min-w-0"><p class="field-label">{label}</p>
      <div class="relative overflow-hidden rounded-[var(--radius-media)] bg-subtle {aspect}" {hidden}>
        <img {src} class="size-full object-cover" alt="">
        <button class="icon-btn overlay-btn absolute right-2 top-2" type="button" data-clear-picture aria-label="移除图片">{}</button>
      </div><label class="dropzone {aspect}" {show}>{}<span class="text-xs text-muted">点击上传</span>
        <input type="file" data-upload="picture" accept="image/*" class="hidden"></label>
      <input type="url" name="{key}" aria-label="{label}地址" class="field mt-2 !h-9 text-xs" placeholder="或直接粘贴图片地址" value="{val}">
    </div>"#,
        icon16("x"),
        icon("image-plus", "size-5")
    )
}
pub fn pagination(q: &Params, total: i64, page: i64, limit: i64) -> String {
    let last = (total + limit - 1) / limit;
    if last <= 1 {
        return String::new();
    }
    let link = |n: i64, label: &str| {
        let mut params = q.clone();
        params.insert("page".to_string(), n.to_string());
        let href = esc(&serde_urlencoded::to_string(params).unwrap_or_default());
        format!(
            r#"<a class="capsule capsule--xs border border-hairline transition-colors hover:bg-subtle" href="?{href}">{label}</a>"#
        )
    };
    let prev = if page > 1 {
        link(page - 1, "上一页")
    } else {
        String::new()
    };
    let next = if page < last {
        link(page + 1, "下一页")
    } else {
        String::new()
    };
    format!(
        r#"<nav class="mt-8 flex flex-wrap items-center justify-end gap-3 text-sm" aria-label="分页">{prev}
      <span class="font-mono text-xs text-muted">{page} / {last}</span>{next}</nav>"#
    )
}
