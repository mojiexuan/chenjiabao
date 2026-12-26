use crate::{
    Error, Result,
    kernel::{Extensions, Lifecycle},
    plugins::{manager::Manager, options::Options},
};
use moka::future::Cache;
use serde_json::Value;
use sqlx::PgPool;
use std::{
    sync::{
        Arc, Mutex, Weak,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};

struct Window {
    until: Instant,
    used: u32,
}
impl Window {
    fn take(&mut self, now: Instant, period: Duration, limit: u32) -> bool {
        if now >= self.until {
            self.until = now + period;
            self.used = 0;
        }
        if self.used >= limit {
            return false;
        }
        self.used += 1;
        true
    }
}

// Bound the public cache by payload size as well as a minimum cost per key.
fn value_size(v: &Value) -> usize {
    std::mem::size_of::<Value>()
        + match v {
            Value::String(s) => s.len(),
            Value::Array(a) => a.iter().map(value_size).sum(),
            Value::Object(o) => o.iter().map(|(k, v)| k.len() + 32 + value_size(v)).sum(),
            _ => 0,
        }
}

pub type Context = Arc<RequestContext>;
#[derive(Clone)]
pub struct RequestContext {
    pub options: Arc<Options>,
    pub theme: &'static crate::themes::Theme,
    pub(crate) theme_pack: Option<Arc<crate::themes::Pack>>,
    pub modules: crate::kernel::Modules,
    pub navigation: Arc<crate::site::Navigation>,
    pub user: Option<Value>,
    pub token: Option<String>,
    pub csrf: String,
    pub nonce: String,
    pub settings: Arc<Value>,
    pub socials: Arc<Value>,
    pub base: String,
    pub ip: String,
}

#[derive(Clone)]
pub struct AppState(Arc<Services>);
impl std::ops::Deref for AppState {
    type Target = Services;
    fn deref(&self) -> &Services {
        &self.0
    }
}
pub struct Services {
    pub(crate) business: crate::plugins::business::Fleet,
    pub(crate) packages: Arc<crate::plugins::packages::Library>,
    pub config: Arc<crate::content::SettingsCache>,
    pub extensions: Extensions,
    pub options: Arc<Options>,
    pub navigation: Arc<crate::site::Navigation>,
    cache: Cache<(u64, String), Arc<Value>>,
    pub(crate) pages: crate::site::hot::Pages,
    pub(crate) manager: Weak<Manager>,
    pub(crate) lifecycle: Lifecycle,
    pub(crate) shared: Arc<Shared>,
}

impl std::ops::Deref for Services {
    type Target = Shared;
    fn deref(&self) -> &Shared {
        &self.shared
    }
}

// Process-wide resources must survive a remount. In particular reconfiguring
// a plugin cannot reset a rate limit or create another database pool.
pub struct Shared {
    content_version: AtomicU64,
    fallback: &'static crate::themes::Theme,
    pub db: PgPool,
    pub production: bool,
    pub secret: String,
    pub base: String,
    pub rendered: Cache<String, Arc<crate::markdown::Rendered>>,
    pub og: Cache<String, axum::body::Bytes>,
    limits: Cache<String, Arc<Mutex<Window>>>,
    redis: Option<redis::aio::ConnectionManager>,
    pub trust_proxy: bool,
    pub cpu: Arc<tokio::sync::Semaphore>,
    pub(crate) wasm_cpu: Arc<tokio::sync::Semaphore>,
    pub(crate) wasm_events: tokio::sync::Notify,
}
impl Shared {
    pub async fn new(
        db: PgPool,
        secret: String,
        production: bool,
        base: String,
        fallback: &'static crate::themes::Theme,
    ) -> Arc<Self> {
        let redis = match (std::env::var("REDIS_HOST"), std::env::var("REDIS_PORT")) {
            (Ok(host), Ok(port)) if !host.is_empty() && !port.is_empty() => {
                let connect = async {
                    let cli = redis::Client::open(format!("redis://{host}:{port}/"))?;
                    cli.get_connection_manager().await
                };
                match tokio::time::timeout(Duration::from_secs(2), connect).await {
                    Ok(Ok(manager)) => Some(manager),
                    _ => {
                        tracing::warn!("Redis 不可用，使用本机限流");
                        None
                    }
                }
            }
            _ => None,
        };
        Self::from_parts(db, secret, production, base, redis, fallback)
    }

    pub(crate) fn from_parts(
        db: PgPool,
        secret: String,
        production: bool,
        base: String,
        redis: Option<redis::aio::ConnectionManager>,
        fallback: &'static crate::themes::Theme,
    ) -> Arc<Self> {
        Arc::new(Self {
            content_version: AtomicU64::new(0),
            fallback,
            db,
            secret,
            production,
            base,
            redis,
            wasm_events: Default::default(),
            rendered: Cache::builder()
                .max_capacity(32 << 20)
                .weigher(|_: &String, v: &Arc<crate::markdown::Rendered>| {
                    (v.html.len() + v.toc.len() * 96) as u32
                })
                .build(),
            og: Cache::builder()
                .max_capacity(128)
                .time_to_live(Duration::from_secs(3600))
                .build(),
            limits: Cache::builder()
                .max_capacity(100_000)
                .time_to_idle(Duration::from_secs(86400))
                .build(),
            trust_proxy: std::env::var("TRUST_PROXY").is_ok_and(|v| v == "true" || v == "1"),
            cpu: Arc::new(tokio::sync::Semaphore::new(
                std::thread::available_parallelism().map_or(2, |n| n.get().clamp(2, 8)),
            )),
            wasm_cpu: Arc::new(tokio::sync::Semaphore::new(
                std::thread::available_parallelism().map_or(1, |n| (n.get() / 2).clamp(1, 4)),
            )),
        })
    }
}

impl AppState {
    pub(crate) fn with_business(mut self, fleet: crate::plugins::business::Fleet) -> Self {
        Arc::get_mut(&mut self.0)
            .expect("newly mounted state")
            .business = fleet;
        self
    }

    pub(crate) fn mount(
        shared: Arc<Shared>,
        manager: Weak<Manager>,
        extensions: Extensions,
        options: Options,
        lifecycle: Lifecycle,
        packages: Arc<crate::plugins::packages::Library>,
        previous: Option<&AppState>,
    ) -> Self {
        let modules = extensions.modules;
        // Settings, aggregate queries and navigation depend on the module set.
        // A late read from the outgoing generation cannot refill the new cache.
        let (config, navigation, cache) =
            match previous.filter(|old| old.extensions.modules == modules) {
                Some(old) => (
                    old.config.clone(),
                    old.navigation.clone(),
                    old.cache.clone(),
                ),
                None => (
                    Arc::new(crate::content::SettingsCache::new(shared.fallback)),
                    Arc::new(crate::site::Navigation::new(modules)),
                    Cache::builder()
                        .max_capacity(32 << 20)
                        .weigher(|_: &(u64, String), v: &Arc<Value>| {
                            value_size(v).clamp(1 << 14, u32::MAX as usize) as u32
                        })
                        .time_to_live(Duration::from_secs(5))
                        .build(),
                ),
            };
        Self(Arc::new(Services {
            // Native callbacks, module selection and options belong to this mount.
            pages: Default::default(),
            business: Default::default(),
            packages,
            shared,
            manager,
            extensions,
            options: Arc::new(options),
            lifecycle,
            config,
            navigation,
            cache,
        }))
    }

    pub async fn allow(&self, key: &str, limit: u32, seconds: u64) -> bool {
        let seconds = seconds.max(1);
        let key = format!("mjx:{seconds}:{key}");
        if let Some(mut redis) = self.redis.clone() {
            let mut pipe = redis::pipe();
            pipe.atomic()
                .cmd("INCR")
                .arg(&key)
                .cmd("EXPIRE")
                .arg(&key)
                .arg(seconds)
                .arg("NX")
                .ignore();
            if let Ok(Ok((n,))) = tokio::time::timeout(
                Duration::from_millis(150),
                pipe.query_async::<(u64,)>(&mut redis),
            )
            .await
            {
                return n <= u64::from(limit);
            }
        }
        let window = self
            .limits
            .get_with(key, async {
                Arc::new(Mutex::new(Window {
                    until: Instant::now(),
                    used: 0,
                }))
            })
            .await;
        window.lock().unwrap_or_else(|e| e.into_inner()).take(
            Instant::now(),
            Duration::from_secs(seconds),
            limit,
        )
    }
    pub fn invalidate(&self) {
        // A query that started before a write may still finish after this call.
        // Its key belongs to the old version, even across a concurrent remount.
        self.content_version.fetch_add(1, Ordering::Release);
        self.cache.invalidate_all();
        self.og.invalidate_all();
    }
    /// Public data is read-only. A hit clones one pointer even for large posts.
    pub async fn cached<F>(&self, key: String, load: F) -> Result<Arc<Value>>
    where
        F: std::future::Future<Output = Result<Value>>,
    {
        let version = self.content_version.load(Ordering::Acquire);
        self.cache
            .try_get_with((version, key), async { load.await.map(Arc::new) })
            .await
            .map_err(|err: Arc<Error>| (*err).clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rate_limit_expires_from_first_hit() {
        let start = Instant::now();
        let period = Duration::from_secs(60);
        let mut window = Window {
            until: start,
            used: 0,
        };
        assert!(window.take(start, period, 1));
        assert!(!window.take(start + Duration::from_secs(59), period, 1));
        assert!(window.take(start + period, period, 1));
    }
}
