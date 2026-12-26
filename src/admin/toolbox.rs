use super::*;
use ui::*;

fn editor(kind: &str, all: &Value, cats: &Value, q: &Params) -> Result<String> {
    let arg = if kind == "tools" { "tool" } else { "category" };
    let Some(raw) = q.get(arg) else {
        return Ok(String::new());
    };
    let empty = json!({"order":0,"categoryId":q.get("in").and_then(|v|v.parse::<i64>().ok())});
    let (v, path, method, verb) = if raw == "new" {
        (&empty, kind.to_owned(), "POST", "添加")
    } else {
        let id = i64::from(id_of(raw)?);
        let v = rows(all)
            .iter()
            .find(|v| num(v, "id") == id)
            .ok_or_else(Error::not_found)?;
        (v, format!("{kind}/{id}"), "PUT", "编辑")
    };
    let (name, len) = if arg == "tool" {
        ("工具", 100)
    } else {
        ("分类", 60)
    };
    let mut controls = field(
        v,
        "name",
        &format!("{name}名 *"),
        &format!("required maxlength={len}"),
    );
    if arg == "tool" {
        let mut options = String::new();
        for c in rows(cats) {
            let id = num(c, "id");
            let selected = if id == num(v, "categoryId") {
                "selected"
            } else {
                ""
            };
            options += &format!(
                r#"<option value="{id}" {selected}>{}</option>"#,
                e(c, "name")
            );
        }
        controls += &format!(
            r#"<label class="block"><span class="field-label">分类 *</span><select name="categoryId" class="field" required>{options}</select></label>"#
        );
    }
    controls += &forms::order(v);
    let columns = if arg == "tool" {
        "sm:grid-cols-[1fr_1fr_8rem]"
    } else {
        "sm:grid-cols-[1fr_8rem]"
    };
    Ok(format!(
        r#"<div id="edit" class="panel mb-8 scroll-mt-24">
        <div class="mb-5 flex items-center justify-between"><p class="eyebrow">{verb}{name}</p>
          <a href="/admin/toolbox" class="icon-btn" aria-label="取消">{}</a></div>
        <form data-api="{path}" data-method="{method}" data-redirect="/admin/toolbox" class="space-y-5">
        <div class="grid grid-cols-1 gap-5 {columns}">{controls}</div>{}</form></div>"#,
        icon16("x"),
        btn(
            "type=submit",
            if raw == "new" {
                "添加"
            } else {
                "保存修改"
            },
            "save",
            "sm"
        )
    ))
}

fn buttons(arg: &str, kind: &str, id: i64) -> String {
    format!(
        r#"<a class="icon-btn" aria-label="编辑" href="?{arg}={id}#edit">{}</a>{}"#,
        icon("pencil", "size-3.5"),
        delete(kind, id)
    )
}

pub fn render(data: &Value, q: &Params) -> Result<String> {
    let cats = &data["categories"];
    let tools = &data["tools"];
    let mut body = heading(
        "内容",
        "工具箱",
        "关于页「在用的工具」的预览和编辑，空分类不会显示在前台",
        "",
    );
    let add = r#"href="?category=new#edit""#;
    body += &format!(
        r#"<div class="mb-8 flex flex-wrap items-center justify-between gap-4">
        <p class="eyebrow">Toolbox / 编辑</p>{}</div>"#,
        btn(add, "添加分类", "plus", "sm secondary")
    );
    if q.contains_key("category") {
        body += &editor("tool-categories", cats, cats, q)?;
    } else {
        body += &editor("tools", tools, cats, q)?;
    }
    if rows(cats).is_empty() {
        return Ok(body
            + &format!(
                r#"<div class="border-y border-[var(--line-strong)] py-20 text-center">
            <p class="eyebrow">01 · TOOLBOX</p><p class="mt-4 font-serif text-3xl">还没有分类</p>
            <p class="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
            先建一个分类，比如前端、后端、设计，再把常用的工具放进去。关于页会按这里的顺序展示。</p>{}</div>"#,
                btn(add, "添加第一个分类", "plus", "mt-6")
            ));
    }
    body += r#"<div class="grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">"#;
    let mut by_cat: HashMap<i64, Vec<&Value>> = HashMap::new();
    for t in rows(tools) {
        by_cat.entry(num(t, "categoryId")).or_default().push(t);
    }
    for (i, c) in rows(cats).iter().enumerate() {
        let id = num(c, "id");
        body += &format!(
            r#"<section class="flex flex-col border-t border-[var(--line-strong)] pt-6">
            <div class="flex items-start justify-between gap-3"><p class="eyebrow min-w-0 truncate">{:02} · {}</p>
            <div class="flex shrink-0 items-center gap-1">{}</div></div><ul class="mt-5 flex-1 space-y-1">"#,
            i + 1,
            e(c, "name"),
            buttons("category", "tool-categories", id)
        );
        for t in by_cat.get(&id).into_iter().flatten() {
            body += &format!(
                r#"<li class="group flex items-center justify-between gap-2 py-0.5">
                <span class="font-serif text-xl">{}</span>
                <span class="flex shrink-0 items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">{}</span></li>"#,
                e(t, "name"),
                buttons("tool", "tools", num(t, "id"))
            );
        }
        body += &format!(
            r#"</ul><a href="?tool=new&amp;in={id}#edit" class="mt-5 inline-flex w-fit items-center gap-1.5 text-xs text-muted hover:text-accent">{}添加工具</a></section>"#,
            icon("plus", "size-3.5")
        );
    }
    Ok(body
        + &format!(
            r#"<a {add} class="group flex min-h-32 flex-col items-start border-t border-dashed border-[var(--line-strong)] pt-6 text-left">
      <span class="eyebrow">新分类</span><span class="mt-auto inline-flex items-center gap-2 font-serif text-xl text-faint transition-colors group-hover:text-body">{}添加分类</span></a></div>
      <p class="field-hint !mt-10">删除分类会连同分类下的工具一起删除，前台只展示有工具的分类。</p>"#,
            icon16("plus")
        ))
}
