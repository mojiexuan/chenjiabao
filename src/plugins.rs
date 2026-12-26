//! The binary's composition root. Built-ins and optional native extensions
//! share one registration API. No directory scans or shared libraries.
use crate::{
    AppState, account, admin, content,
    kernel::{Event, Kernel, Plugin, Registry, Slot, Topic},
    site, syndication,
};
use std::env;

pub const SEARCH_DEFAULT: &str = "search.postgres";
pub const PLUGINS: &[Plugin] = &[
    Plugin::native("cache", &[], |r| {
        for topic in [
            Topic::AdminChanged,
            Topic::CommentCreated,
            Topic::LinkSubmitted,
        ] {
            r.on(topic, i16::MIN, clear_public_cache);
        }
        Ok(())
    }),
    Plugin::native(SEARCH_DEFAULT, &[], |r| {
        r.search_provider(|db, q| Box::pin(content::postgres_search(db, q)))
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

fn clear_public_cache(state: &AppState, _: Event<'_>) {
    state.invalidate();
}

pub fn build() -> Result<Kernel, String> {
    let disabled = env::var("CMS_DISABLED_PLUGINS").unwrap_or_default();
    let provider = env::var("CMS_SEARCH_PROVIDER").unwrap_or_default();
    let provider = match provider.trim() {
        "" => SEARCH_DEFAULT,
        id => id,
    };
    Registry::new(PLUGINS).build(&disabled, provider)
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
