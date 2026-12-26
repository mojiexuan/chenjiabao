use super::*;
use crate::plugins::{Registry, SEARCH_DEFAULT};
use serde_json::json;

fn package(id: &str, body: &str, enabled: bool) -> Stored {
    let wasm = wat::parse_str(format!(
        r#"(module (memory (export "memory") 1)
        (func (export "render") (param i32 i32) (result i64) {body}))"#
    ))
    .unwrap();
    let json = serde_json::to_vec(&json!({
        "id": id, "name":"示例","version":"1.0.0","api":1,"slot":"article.after-content",
        "requires":[],"wasm":STANDARD.encode(&wasm)
    }))
    .unwrap();
    Stored {
        bundle: STANDARD.encode(&json),
        digest: hex::encode(Sha256::digest(json)),
        enabled,
        grants: Vec::new(),
        epoch: 0,
        ..Stored::default()
    }
}

#[test]
fn disabled_guests_and_offline_inspection_do_not_execute() {
    let mut bundles = Bundles::from([(
        "ext.stopped".into(),
        package("ext.stopped", "unreachable", false),
    )]);
    let stopped = Library::build(1, &[], &bundles, None, Some(&HashSet::new())).unwrap();
    assert!(stopped.articles.is_none());
    assert!(stopped.entries["ext.stopped"].program.is_none());
    bundles.get_mut("ext.stopped").unwrap().enabled = true;
    assert!(Library::build(2, &[], &bundles, None, None).is_ok());
    assert!(Library::build(2, &[], &bundles, Some(&stopped), Some(&HashSet::new())).is_err());
}

#[test]
fn startup_isolates_bad_keys_and_temporarily_missing_native_dependencies() {
    let mut raw = package("ext.optional", "i64.const 0", true);
    let mut value: serde_json::Value = serde_json::from_slice(&raw.bytes().unwrap()).unwrap();
    value["requires"] = json!(["comments"]);
    let bytes = serde_json::to_vec(&value).unwrap();
    raw.bundle = STANDARD.encode(&bytes);
    raw.digest = hex::encode(Sha256::digest(&bytes));
    let (bundles, read_only) =
        decode_bundles(&json!({"ext.optional":raw,"bad/path":{}}).to_string()).unwrap();
    assert!(read_only);
    assert_eq!(bundles.len(), 1);
    let changes = HashSet::new();
    let initial = Library::restore(1, &[], &bundles, None, Some(&changes)).unwrap();
    let guest = &initial.entries["ext.optional"];
    assert!(!guest.info.broken && guest.guard.blocked());
    assert!(initial.articles.is_none());
    let kernel = Registry::new(PLUGINS).build("", SEARCH_DEFAULT).unwrap();
    let next = Library::build(2, &kernel.active, &bundles, Some(&initial), Some(&changes)).unwrap();
    assert!(next.articles.is_some());
    assert!(Library::build(3, &[], &bundles, Some(&next), Some(&changes)).is_err());
}

#[test]
fn replicas_recreate_all_changed_modules_and_reuse_untouched_ones() {
    let bundles = ["ext.a", "ext.b", "ext.c"]
        .into_iter()
        .map(|id| (id.into(), package(id, "i64.const 0", true)))
        .collect();
    let first = Library::build(1, &[], &bundles, None, Some(&HashSet::new())).unwrap();
    let second = Library::build(
        3,
        &[],
        &bundles,
        Some(&first),
        Some(&HashSet::from(["ext.a", "ext.c"])),
    )
    .unwrap();
    for id in ["ext.a", "ext.b", "ext.c"] {
        assert_eq!(
            Arc::ptr_eq(
                first.entries[id].program.as_ref().unwrap(),
                second.entries[id].program.as_ref().unwrap()
            ),
            id == "ext.b"
        );
    }
}

#[test]
fn persisted_permissions_are_bound_to_manifest_and_revision() {
    let mut raw = package("ext.audit", "i64.const 0", true);
    let mut manifest: serde_json::Value = serde_json::from_slice(&raw.bytes().unwrap()).unwrap();
    assert_eq!(
        serde_json::to_value(&raw)
            .unwrap()
            .as_object()
            .unwrap()
            .len(),
        3
    );
    manifest["api"] = json!(2);
    manifest["slot"] = json!("none");
    manifest["permissions"] = json!(["admin.page", "events.posts"]);
    let bytes = serde_json::to_vec(&manifest).unwrap();
    raw.bundle = STANDARD.encode(&bytes);
    raw.digest = hex::encode(Sha256::digest(&bytes));
    let load = |bundle: &Stored| {
        Library::build(
            5,
            &[],
            &Bundles::from([("ext.audit".into(), bundle.clone())]),
            None,
            Some(&HashSet::new()),
        )
    };
    assert!(load(&raw).is_err());
    raw.epoch = 6;
    assert!(load(&raw).is_err());
    raw.epoch = 5;
    raw.grants = vec!["admin.page".into()];
    let active = load(&raw).unwrap();
    assert!(active.home.is_none() && active.articles.is_none());
    for bad in [
        vec!["admin.page", "admin.page"],
        vec!["data.posts"],
        vec!["admin.root"],
    ] {
        raw.grants = bad.into_iter().map(String::from).collect();
        let bundles = Bundles::from([("ext.audit".into(), raw.clone())]);
        assert!(Library::build(5, &[], &bundles, Some(&active), Some(&HashSet::new())).is_err());
        assert!(Library::build(5, &[], &bundles, None, None).is_err());
        raw.enabled = false;
        assert!(load(&raw).is_err());
        raw.enabled = true;
    }
}

#[test]
fn api_1_rejects_permission_fields_and_keeps_its_storage_format() {
    let raw = package("ext.legacy", "i64.const 0", true);
    let bytes = raw.bytes().unwrap();
    let mut value: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    for field in [json!([]), json!(null), json!(["data.posts"])] {
        value["permissions"] = field;
        assert!(parse(&serde_json::to_vec(&value).unwrap()).is_err());
    }
    assert_eq!(parse(&bytes).unwrap().0.api, 1);
    let encoded = serde_json::to_value(&raw).unwrap();
    assert_eq!(
        encoded,
        json!({"bundle":raw.bundle,"digest":raw.digest,"enabled":true})
    );
}

#[tokio::test]
async fn busy_workers_skip_an_uncached_slot_and_recover_on_next_request() {
    let mut shared = crate::state::Shared::from_parts(
        sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://127.0.0.1:1/unused")
            .unwrap(),
        String::new(),
        false,
        String::new(),
        None,
        crate::themes::default_theme(),
    );
    Arc::get_mut(&mut shared).unwrap().wasm_cpu = Arc::new(tokio::sync::Semaphore::new(1));
    let kernel = Registry::new(PLUGINS).build("", SEARCH_DEFAULT).unwrap();
    let bundles = Bundles::from([(
        "ext.tip".into(),
        package(
            "ext.tip",
            "local.get 0 i64.extend_i32_u i64.const 32 i64.shl local.get 1 i64.extend_i32_u i64.or",
            true,
        ),
    )]);
    let library = Library::build(1, &kernel.active, &bundles, None, Some(&HashSet::new())).unwrap();
    let state = AppState::mount(
        shared,
        Default::default(),
        kernel.extensions,
        Default::default(),
        Default::default(),
        Arc::new(library),
        None,
    );
    let plan = state.packages.articles.as_ref().unwrap();
    let busy = state.wasm_cpu.acquire().await.unwrap();
    let settings = json!({});
    assert!(
        plan.render(&state, &settings, "<Post>", "/p")
            .await
            .is_none()
    );
    drop(busy);
    let first = plan
        .render(&state, &settings, "<Post>", "/p")
        .await
        .unwrap();
    assert!(first.after.contains("&lt;Post&gt;"));
    let _busy = state.wasm_cpu.acquire().await.unwrap();
    assert!(Arc::ptr_eq(
        &first,
        &plan
            .render(&state, &settings, "<Post>", "/p")
            .await
            .unwrap()
    ));
}
