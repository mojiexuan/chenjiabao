use super::*;
use crate::plugins::{PLUGINS, SEARCH_DEFAULT};
use serde_json::json;
use sqlx::postgres::PgPoolOptions;
use std::sync::{Arc, Mutex};

const SEARCH: Plugin = Plugin::native("search", &[], |r| {
    r.search_provider(|_, q| Box::pin(async move { Ok(json!(q)) }))
});
const BASE: Plugin = Plugin::native("base", &[], |_| Ok(()));
const EXTRA: Plugin = Plugin::native("extra", &["base"], |_| Ok(())).optional();

fn build(modules: &[Plugin]) -> Kernel {
    Registry::new(modules).build("", "search").unwrap()
}

fn state(extensions: Extensions) -> AppState {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://127.0.0.1:1/unused")
        .unwrap();
    let shared = crate::state::Shared::from_parts(
        pool,
        String::new(),
        false,
        String::new(),
        None,
        crate::themes::default_theme(),
    );
    AppState::mount(
        shared,
        Default::default(),
        extensions,
        Default::default(),
        Lifecycle::default(),
        Default::default(),
        None,
    )
}

#[test]
fn resolve_dependencies_before_install_and_keep_stable_ties() {
    let kernel = build(&[EXTRA, SEARCH, BASE]);
    assert_eq!(
        kernel.active.iter().map(|p| p.id).collect::<Vec<_>>(),
        ["search", "base", "extra"]
    );
    let modules = [EXTRA, SEARCH, BASE];
    let kernel = Registry::new(&modules).build(" extra, ", "search").unwrap();
    assert_eq!(kernel.disabled[0].id, "extra");
    assert_eq!(kernel.active.len(), 2);
}

#[tokio::test]
async fn optional_route_panics_block_the_owners_routes_and_callbacks_only() {
    use axum::{body::Body, http::Request, routing::get};
    use tower_service::Service;
    async fn failed() -> &'static str {
        panic!("broken route")
    }
    let fragile = Plugin::native("fragile", &[], |r| {
        r.mount(Router::new().route("/bad", get(failed)).route(
            "/input",
            get(|| async { axum::http::StatusCode::BAD_REQUEST }),
        ));
        r.mount(Router::new().route("/same", get(|| async { "ok" })));
        r.slot(Slot::AfterContent, 0, |_| "extra".into());
        Ok(())
    })
    .optional();
    let other = Plugin::native("other", &[], |r| {
        r.mount(Router::new().route("/other", get(|| async { "ok" })));
        Ok(())
    })
    .optional();
    let kernel = build(&[SEARCH, fragile, other]);
    let state = state(kernel.extensions);
    let mut app: Router = kernel.routes.with_state(state.clone());
    for (url, expected) in [
        ("/input", 400),
        ("/same", 200),
        ("/bad", 503),
        ("/same", 503),
        ("/other", 200),
    ] {
        let request = Request::builder().uri(url).body(Body::empty()).unwrap();
        assert_eq!(app.call(request).await.unwrap().status(), expected);
    }
    assert_eq!(
        state.extensions.article.render(Slot::AfterContent, &view()),
        ""
    );
}

#[test]
fn business_routes_and_shared_settings_follow_all_sixteen_combinations() {
    let registry = Registry::new(PLUGINS);
    let plugins = [
        Module::Comments,
        Module::Gallery,
        Module::Links,
        Module::Toolbox,
    ];
    for disabled in 0..16 {
        let enabled = |index: usize| disabled & (1 << index) == 0;
        let config = plugins
            .iter()
            .enumerate()
            .filter_map(|(i, m)| (!enabled(i)).then_some(m.id()))
            .collect::<Vec<_>>()
            .join(",");
        let kernel = registry.build(&config, SEARCH_DEFAULT).unwrap();
        let modules = kernel.extensions.modules;
        assert_eq!(modules.comments(), enabled(0));
        assert_eq!(modules.gallery(), enabled(1));
        assert_eq!(modules.links(), enabled(2));
        assert_eq!(modules.toolbox(), enabled(3));
        let settings = crate::content::defaults(modules);
        for (key, visible) in [
            ("siteName", true),
            ("commentsEnabled", enabled(0)),
            ("commentsRequireApproval", enabled(0)),
            ("linkApplyEnabled", enabled(2)),
            ("notifyEmail", enabled(0) || enabled(2)),
        ] {
            assert_eq!(settings.get(key).is_some(), visible, "{config}: {key}");
        }
        for (name, visible) in [
            ("comments", enabled(0)),
            ("albums", enabled(1)),
            ("photos", enabled(1)),
            ("links", enabled(2)),
            ("tool-categories", enabled(3)),
            ("tools", enabled(3)),
            ("videos", true),
            ("media", true),
            ("socials", true),
        ] {
            assert_eq!(modules.admin_enabled(name), visible, "{config}: {name}");
        }
    }
}

#[test]
fn invalid_graphs_and_configuration_do_not_start() {
    let cycle = Plugin::native("base", &["extra"], |_| Ok(()));
    for (entries, off, reason) in [
        (vec![SEARCH, BASE, BASE], "", "重复插件"),
        (vec![SEARCH, EXTRA], "", "缺少已启用的依赖"),
        (
            vec![
                SEARCH,
                BASE,
                EXTRA,
                Plugin::native("other", &["extra"], |_| Ok(())),
            ],
            "extra",
            "缺少已启用的依赖",
        ),
        (vec![SEARCH, cycle, EXTRA], "", "循环依赖"),
        (
            vec![
                SEARCH,
                Plugin {
                    api: API_VERSION + 1,
                    ..BASE
                },
            ],
            "",
            "需要 API",
        ),
        (
            vec![
                SEARCH,
                Plugin {
                    id: "bad/id",
                    ..BASE
                },
            ],
            "",
            "无效插件标识",
        ),
        (vec![SEARCH, BASE], "base", "不能停用"),
        (vec![SEARCH], "missing", "未知插件"),
        (vec![BASE], "", "搜索服务"),
    ] {
        let error = Registry::new(&entries).build(off, "search").err().unwrap();
        assert!(error.contains(reason), "{error}");
    }
}

#[test]
fn collisions_fail_startup_instead_of_overwriting_another_plugin() {
    let a = Plugin::native("a", &[], |r| r.override_share(|_| String::new()));
    let b = Plugin { id: "b", ..a };
    assert!(
        Registry::new(&[SEARCH, a, b])
            .build("", "search")
            .err()
            .unwrap()
            .contains("article.share")
    );
    let route = Plugin::native("route", &[], |r| {
        r.mount(Router::new().route("/hello", axum::routing::get(|| async { "hello" })));
        Ok(())
    });
    let collision = Plugin {
        id: "other",
        ..route
    };
    assert!(
        Registry::new(&[SEARCH, route, collision])
            .build("", "search")
            .err()
            .unwrap()
            .contains("other")
    );
}

#[test]
fn cold_boot_rebuilds_modules_and_discards_partial_registrations() {
    let observer = Plugin::native("observer", &[], |r| {
        if r.modules().comments() {
            r.slot(Slot::BeforeContent, 0, |_| "stale".into());
        }
        Ok(())
    });
    let broken = Plugin::business(Module::Comments, &[], |r| {
        r.slot(Slot::BeforeContent, 0, |_| "partial".into());
        Err("failed after registration".into())
    });
    let panicking = Plugin::native("panicking", &[], |r| {
        r.override_share(|_| "partial".into())?;
        panic!("route conflict")
    })
    .optional();
    let plugins = [SEARCH, observer, broken, panicking];
    let registry = Registry::new(&plugins);
    assert!(registry.build("", "search").is_err());
    let (kernel, _) = registry.restore("", "search", &Default::default()).unwrap();
    assert_eq!(
        kernel.disabled.iter().map(|p| p.id).collect::<Vec<_>>(),
        ["comments", "panicking"]
    );
    assert!(!kernel.extensions.modules.comments());
    let article = kernel.extensions.article;
    assert!(article.render(Slot::BeforeContent, &view()).is_empty());
    assert_eq!(article.share(&view(), |_| "default".into()), "default");
}

#[test]
fn cold_boot_releases_partial_lifecycles_before_each_retry() {
    use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
    static OPEN: AtomicUsize = AtomicUsize::new(0);
    let base = BASE.lifecycle(|_, _| {
        assert_eq!(OPEN.fetch_add(1, SeqCst), 0);
        Ok(Box::new(|| {
            OPEN.fetch_sub(1, SeqCst);
        }))
    });
    let broken = EXTRA.lifecycle(|_, _| Err("start failed".into()));
    let panicking = Plugin::native("panicking", &[], |_| Ok(()))
        .optional()
        .lifecycle(|_, _| panic!("start panic"));
    let plugins = [SEARCH, base, broken, panicking];
    let registry = Registry::new(&plugins);
    let strict = registry.build("", "search").unwrap();
    assert!(
        Lifecycle::prepare(
            &strict.active,
            &Default::default(),
            None,
            Default::default()
        )
        .is_err()
    );
    assert_eq!(OPEN.load(SeqCst), 0);
    let (kernel, resources) = registry.restore("", "search", &Default::default()).unwrap();
    assert_eq!(
        kernel.active.iter().map(|p| p.id).collect::<Vec<_>>(),
        ["search", "base"]
    );
    assert_eq!(OPEN.load(SeqCst), 1);
    drop(resources);
    assert_eq!(OPEN.load(SeqCst), 0);
}

#[test]
fn cold_boot_preserves_configuration_dependency_and_required_failures() {
    let required = Plugin::native("required", &[], |_| Err("optional extra failed".into()));
    let optional = EXTRA.lifecycle(|_, _| Err("start failed".into()));
    let consumer = Plugin::native("consumer", &["extra"], |_| Ok(()));
    let provider = SEARCH
        .optional()
        .lifecycle(|_, _| Err("provider failed".into()));
    for (plugins, disabled, provider) in [
        (vec![SEARCH, BASE, EXTRA, required], "", "search"),
        (vec![SEARCH, BASE, optional, consumer], "", "search"),
        (vec![provider], "", "search"),
        (vec![SEARCH.optional()], "search", "search"),
        (vec![SEARCH], "unknown", "search"),
        (vec![SEARCH], "", "unknown"),
        (vec![SEARCH, EXTRA], "", "search"),
    ] {
        assert!(
            Registry::new(&plugins)
                .restore(disabled, provider, &Default::default())
                .is_err()
        );
    }
}

#[tokio::test]
async fn search_is_resolved_once_and_bad_selections_fail_fast() {
    let mut entries = PLUGINS.to_vec();
    entries.push(SEARCH);
    let registry = Registry::new(&entries);
    assert!(registry.build("", "missing").is_err());
    assert!(registry.build(SEARCH_DEFAULT, SEARCH_DEFAULT).is_err());
    let kernel = registry.build(SEARCH_DEFAULT, "search").unwrap();
    let state = state(kernel.extensions);
    assert_eq!(
        state.extensions.search(&state.db, "测试").await.unwrap(),
        json!("测试")
    );
}

fn view() -> Article<'static> {
    static OPTIONS: std::sync::LazyLock<crate::plugins::options::Options> =
        std::sync::LazyLock::new(Default::default);
    Article {
        post: &Value::Null,
        options: &OPTIONS,
        related: &[],
        canonical: "https://example.invalid/posts/example",
        theme: crate::themes::default_theme(),
    }
}

#[test]
fn ordered_filters_slots_overrides_and_failure_fallback() {
    let first = Plugin::native("first", &[], |r| {
        r.filter_article(2, |_, v| Some(format!("{v}C")));
        r.slot(Slot::BeforeContent, 1, |_| "A".into());
        r.slot(Slot::BeforeContent, 1, |_| "B".into());
        r.slot(Slot::AfterContent, 1, |_| "D".into());
        r.override_share(|view| view.canonical.into())
    });
    let second = Plugin::native("second", &["first"], |r| {
        r.filter_article(1, |_, v| Some(format!("{v}B")));
        r.filter_article(1, |_, _| panic!("broken filter"));
        r.slot(Slot::BeforeContent, 0, |_| "0".into());
        r.slot(Slot::BeforeContent, 1, |_| panic!("broken slot"));
        Ok(())
    });
    let hooks = build(&[SEARCH, second, first]).extensions.article;
    let v = view();
    assert_eq!(hooks.filter(&v, "A"), "ABC");
    assert_eq!(hooks.render(Slot::BeforeContent, &v), "0AB");
    assert_eq!(hooks.render(Slot::AfterContent, &v), "D");
    assert!(hooks.render(Slot::AfterArticle, &v).is_empty());
    assert_eq!(hooks.share(&v, |_| "default".into()), v.canonical);
    let broken = Plugin::native("broken", &[], |r| {
        r.override_share(|_| panic!("broken override"))
    });
    let hooks = build(&[SEARCH, broken]).extensions.article;
    assert_eq!(hooks.share(&v, |_| "default".into()), "default");
}

#[test]
fn optional_article_extensions_preserve_unmodified_content_when_disabled() {
    use std::borrow::Cow;
    let registry = Registry::new(PLUGINS);
    let v = view();
    let html = "<pre><code>test</code></pre>";
    let enabled = registry
        .build("", SEARCH_DEFAULT)
        .unwrap()
        .extensions
        .article;
    assert!(enabled.filter(&v, html).contains("code-copy"));
    assert!(matches!(
        enabled.filter(&v, "plain"),
        Cow::Borrowed("plain")
    ));
    let off = registry
        .build("article.copy-code,article.related", SEARCH_DEFAULT)
        .unwrap()
        .extensions
        .article;
    assert!(matches!(off.filter(&v, html), Cow::Borrowed(_)));
    assert_eq!(off.render(Slot::AfterArticle, &v), "");
}

#[test]
fn article_options_affect_only_the_selected_view() {
    let hooks = Registry::new(PLUGINS)
        .build("", SEARCH_DEFAULT)
        .unwrap()
        .extensions
        .article;
    let options = crate::plugins::options::Options::parse(&std::collections::BTreeMap::from([
        ("article.copy-code".into(), "复制 & 试用".into()),
        ("article.related".into(), "1".into()),
    ]))
    .unwrap();
    let posts = [json!({"slug":"first"}), json!({"slug":"second"})];
    let original = Article {
        related: &posts,
        ..view()
    };
    let custom = Article {
        options: &options,
        ..original
    };
    let html = "<pre>test</pre>";
    assert!(
        hooks
            .filter(&custom, html)
            .contains(r#"title="复制 &amp; 试用""#)
    );
    let cards = hooks.render(Slot::AfterArticle, &custom);
    assert!(cards.contains("/posts/first") && !cards.contains("/posts/second"));
    assert!(
        hooks
            .render(Slot::AfterArticle, &original)
            .contains("/posts/second")
    );
    assert!(!hooks.filter(&original, html).contains(" title="));
}

#[tokio::test]
async fn events_route_by_topic_and_a_failed_listener_cannot_block_following_listeners() {
    static TRACE: Mutex<Vec<i32>> = Mutex::new(Vec::new());
    let plugin = Plugin::native("listener", &[], |r| {
        r.on(Topic::CommentCreated, 10, |_, e| {
            if let Event::CommentCreated { id, .. } = e {
                TRACE.lock().unwrap().push(id)
            }
        });
        r.on(Topic::CommentCreated, 1, |_, _| {
            TRACE.lock().unwrap().push(1)
        });
        r.on(Topic::CommentCreated, 2, |_, _| panic!("broken listener"));
        r.on(Topic::LinkSubmitted, 0, |_, _| {
            TRACE.lock().unwrap().push(3)
        });
        Ok(())
    });
    let state = state(build(&[SEARCH, plugin]).extensions);
    state.emit(Event::AdminChanged {
        resource: "posts",
        id: Some(7),
    });
    state.emit(Event::CommentCreated {
        post_id: 7,
        id: 2,
        approved: false,
    });
    state.emit(Event::LinkSubmitted);
    assert_eq!(*TRACE.lock().unwrap(), [1, 2, 3]);
}

#[tokio::test]
async fn panic_pauses_only_the_optional_owners_callbacks_until_remount() {
    use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
    static ATTEMPTS: AtomicUsize = AtomicUsize::new(0);
    let fragile = Plugin::native("fragile", &[], |r| {
        r.on(Topic::LinkSubmitted, 0, |_, _| {
            ATTEMPTS.fetch_add(1, SeqCst);
            panic!("listener failed");
        });
        r.slot(Slot::AfterContent, 0, |_| "A".into());
        r.filter_article(0, |_, _| Some("filtered".into()));
        r.override_share(|_| "custom".into())
    })
    .optional();
    let other = Plugin::native("other", &[], |r| {
        r.slot(Slot::AfterContent, 0, |_| "B".into());
        Ok(())
    })
    .optional();
    let plugins = [SEARCH, fragile, other];
    let state = state(build(&plugins).extensions);
    let article = &state.extensions.article;
    assert_eq!(article.render(Slot::AfterContent, &view()), "AB");
    state.emit(Event::LinkSubmitted);
    state.emit(Event::LinkSubmitted);
    assert_eq!(ATTEMPTS.load(SeqCst), 1);
    assert_eq!(article.render(Slot::AfterContent, &view()), "B");
    assert_eq!(article.filter(&view(), "original"), "original");
    assert_eq!(article.share(&view(), |_| "default".into()), "default");
    let remounted = build(&plugins).extensions.article;
    assert_eq!(remounted.render(Slot::AfterContent, &view()), "AB");
    assert_eq!(article.render(Slot::AfterContent, &view()), "B");
}

#[tokio::test]
async fn a_late_cache_fill_cannot_restore_a_previous_content_version() {
    let state = state(build(&[SEARCH, BASE]).extensions);
    let first = state
        .cached("post".into(), async {
            state.invalidate();
            Ok(json!(1))
        })
        .await
        .unwrap();
    let latest = state
        .cached("post".into(), async { Ok(json!(2)) })
        .await
        .unwrap();
    assert_eq!(*first, json!(1));
    assert_eq!(*latest, json!(2));
}

#[tokio::test]
async fn switching_theme_preserves_cached_article_data() {
    let state = state(
        Registry::new(PLUGINS)
            .build("", SEARCH_DEFAULT)
            .unwrap()
            .extensions,
    );
    let before = state
        .cached("article:x".into(), async { Ok(json!({"post":"x"})) })
        .await
        .unwrap();
    state.emit(Event::AdminChanged {
        resource: "themes",
        id: None,
    });
    let after = state
        .cached("article:x".into(), async { panic!("unnecessary reload") })
        .await
        .unwrap();
    assert!(Arc::ptr_eq(&before, &after));
}

#[tokio::test]
async fn builtins_invalidate_shared_cache_without_mutating_outstanding_reads() {
    let state = state(
        Registry::new(PLUGINS)
            .build("", SEARCH_DEFAULT)
            .unwrap()
            .extensions,
    );
    let mut last = state
        .cached("posts".into(), async { Ok(json!(0)) })
        .await
        .unwrap();
    for (idx, event) in [
        Event::AdminChanged {
            resource: "posts",
            id: Some(7),
        },
        Event::CommentCreated {
            post_id: 7,
            id: 1,
            approved: true,
        },
        Event::LinkSubmitted,
    ]
    .into_iter()
    .enumerate()
    {
        let hit = state
            .cached("posts".into(), async { panic!("cache miss") })
            .await
            .unwrap();
        assert!(Arc::ptr_eq(&last, &hit));
        state.emit(event);
        last = state
            .cached("posts".into(), async { Ok(json!(idx + 1)) })
            .await
            .unwrap();
        assert_eq!(*hit, json!(idx));
        assert_eq!(*last, json!(idx + 1));
    }
}
