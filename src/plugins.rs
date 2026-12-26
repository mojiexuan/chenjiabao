//! The binary's composition root. Built-ins and optional native extensions
//! share one registration API. No directory scans or shared libraries.
pub(crate) mod comments;
pub(crate) mod gallery;
pub(crate) mod links;
pub(crate) mod manager;
pub(crate) mod options;
pub(crate) mod packages;
pub(crate) mod sandbox;
pub(crate) mod toolbox;

use crate::{
    AppState, account, admin, content,
    kernel::{Event, Kernel, Plugin, Registry, Slot, Topic},
    site, syndication,
};

pub const SEARCH_DEFAULT: &str = "search.postgres";
pub const PLUGINS: &[Plugin] = &[
    Plugin::native("cache", &[], |r| {
        r.on(Topic::AdminChanged, i16::MIN, clear_public_cache);
        Ok(())
    }),
    Plugin::native(SEARCH_DEFAULT, &[], |r| {
        if r.modules().gallery() {
            r.search_provider(|db, q| Box::pin(content::postgres_search::<true>(db, q)))
        } else {
            r.search_provider(|db, q| Box::pin(content::postgres_search::<false>(db, q)))
        }
    })
    .optional(),
    Plugin::native("content", &["cache"], |r| {
        r.mount(content::router());
        Ok(())
    }),
    Plugin::native("site", &["content"], |r| {
        r.mount(site::router());
        Ok(())
    }),
    Plugin::native("account", &["content"], |r| {
        r.mount(account::router());
        Ok(())
    }),
    Plugin::native("admin", &["account", "content"], |r| {
        r.mount(admin::router());
        Ok(())
    }),
    Plugin::native("syndication", &["content"], |r| {
        r.mount(syndication::router());
        Ok(())
    }),
    comments::PLUGIN,
    gallery::PLUGIN,
    links::PLUGIN,
    toolbox::PLUGIN,
    Plugin::native("article.copy-code", &["site"], |r| {
        r.filter_article(100, site::article::code_copy);
        Ok(())
    })
    .optional(),
    Plugin::native("article.related", &["site"], |r| {
        r.slot(Slot::AfterArticle, 100, site::article::recommendations);
        Ok(())
    })
    .optional(),
];

fn clear_public_cache(state: &AppState, event: Event<'_>) {
    invalidate_view(state, event);
    // A write accepted before a remount can commit after the new cache has
    // already been populated. Clear both views without replaying listeners.
    if let Some(manager) = state.manager.upgrade() {
        manager.invalidate_newer_view(state, event);
    }
}

fn invalidate_view(state: &AppState, event: Event<'_>) {
    if let Event::AdminChanged { resource, .. } = event {
        if matches!(resource, "themes" | "settings") {
            state.config.invalidate();
        }
        if resource == "themes" {
            // Content and rendered Markdown are independent of the active layout.
            return;
        }
    }
    state.invalidate();
}

pub fn build() -> Result<Kernel, String> {
    let policy = manager::Policy::environment();
    Registry::new(PLUGINS).build(&policy.disabled.join(","), &policy.provider)
}

pub fn list(kernel: &Kernel) {
    for (status, entries) in [("enabled", &kernel.active), ("disabled", &kernel.disabled)] {
        for p in entries {
            println!(
                "{status}\t{}\t{}\tapi={}\t{}\trequires=[{}]",
                p.id,
                p.version,
                p.api,
                if p.optional { "optional" } else { "required" },
                p.requires.join(",")
            );
        }
    }
    println!("search={}", kernel.search_provider);
}
