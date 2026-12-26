mod account;
mod admin;
mod assets;
mod content;
mod db;
mod error;
mod http_layer;
pub mod kernel;
mod markdown;
mod pages;
mod plugins;
mod site;
mod state;
mod syndication;
mod themes;

pub use error::{Error, Result};
pub use pages::{Layout, esc, icon, layout};
pub use state::{AppState, Context};

use axum::http::StatusCode;
use axum::{Router, ServiceExt, extract::DefaultBodyLimit, middleware, routing::get};
use std::{env, net::SocketAddr, time::Duration};
use tower_http::{
    catch_panic::CatchPanicLayer,
    compression::{CompressionLayer, CompressionLevel},
    timeout::TimeoutLayer,
};

fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    if env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--business-worker")) {
        let module = env::args()
            .nth(2)
            .and_then(|id| kernel::Module::named(&id))
            .filter(|_| env::args_os().len() == 3)
            .ok_or("需要指定内置业务插件")?;
        return plugins::business::serve(module);
    }
    // The child never initializes Tokio, dotenv, SQL, tracing or HTTP.
    if env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--plugin-worker")) {
        if env::args_os().len() != 2 {
            return Err("插件工作进程不接受附加参数".into());
        }
        plugins::sandbox::serve()?;
        return Ok(());
    }
    run()
}

#[tokio::main]
async fn run() -> std::result::Result<(), Box<dyn std::error::Error>> {
    if env::args().any(|s| s == "--version") {
        println!("chenjiabao {}", env!("CARGO_PKG_VERSION"));
        return Ok(());
    }
    if std::path::Path::new(".env").exists() {
        dotenvy::from_path(".env").map_err(|_| ".env 格式错误或无法读取")?;
    }
    if env::args().any(|s| s == "--list-themes") {
        for theme in themes::ALL {
            println!("{}\t{}\t{}", theme.id, theme.name, theme.description);
        }
        return Ok(());
    }
    let fallback = themes::configured(&env::var("CMS_THEME").unwrap_or_default())?;
    if env::args().any(|s| s == "--list-plugins") {
        plugins::list(&plugins::build()?);
        return Ok(());
    }
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "chenjiabao=info,sqlx=warn".into()),
        )
        .init();
    if env::var("DB_PASSWORD")
        .unwrap_or_default()
        .trim()
        .is_empty()
    {
        return Err("请设置 DB_PASSWORD".into());
    }
    let pool = db::pool().await?;
    if env::args().any(|s| s == "--list-active-plugins") {
        let (kernel, packages) = plugins::manager::configured(&pool).await?;
        plugins::list(&kernel);
        packages.list();
        return Ok(());
    }
    if env::args().any(|s| s == "--migrate") {
        db::migrate(&pool).await?;
        tracing::info!("数据库已就绪");
        return Ok(());
    }
    let secret = env::var("NUXT_SESSION_PASSWORD").unwrap_or_default();
    if secret.trim().len() < 32 {
        return Err("请设置至少 32 位的 NUXT_SESSION_PASSWORD，迁移时保留原密钥".into());
    }
    let production = env::var("NODE_ENV").as_deref() != Ok("development");
    if production
        && !env::var("ADMIN_EMAIL").is_ok_and(|v| v.trim().parse::<lettre::Address>().is_ok())
    {
        return Err("生产环境必须配置有效的 ADMIN_EMAIL".into());
    }
    let port: u16 = env::var("PORT").unwrap_or_else(|_| "3000".into()).parse()?;
    let addr: SocketAddr = format!(
        "{}:{port}",
        env::var("HOST").unwrap_or_else(|_| "127.0.0.1".into())
    )
    .parse()?;
    let base =
        env::var("NUXT_PUBLIC_SITE_URL").unwrap_or_else(|_| format!("http://localhost:{port}"));
    let shared = state::Shared::new(pool, secret, production, base, fallback).await;
    let app = plugins::manager::Live::start(shared).await?;
    // A burst of new connections can fill the default 128-entry accept
    // queue before any request reaches Axum. The OS may cap this backlog.
    use axum::serve::ListenerExt;
    #[cfg(not(windows))]
    let listener = {
        use tokio::net::TcpSocket;
        let socket = if addr.is_ipv4() {
            TcpSocket::new_v4()?
        } else {
            TcpSocket::new_v6()?
        };
        socket.set_reuseaddr(true)?;
        socket.bind(addr)?;
        socket.listen(8192)?
    };
    #[cfg(windows)]
    let listener = {
        use socket2::{Domain, Protocol, Socket, Type};
        let socket = Socket::new(Domain::for_address(addr), Type::STREAM, Some(Protocol::TCP))?;
        socket.set_nonblocking(true)?;
        socket.bind(&addr.into())?;
        // WinSock2.h defines SOMAXCONN_HINT(N) as -N. Tokio accepts
        // only unsigned backlog values and clamps them to i32::MAX.
        socket.listen(-8192).or_else(|_| socket.listen(i32::MAX))?;
        tokio::net::TcpListener::from_std(socket.into())?
    };
    tracing::info!("Listening on http://{}", listener.local_addr()?);
    axum::serve(
        listener.tap_io(|stream| {
            if let Err(error) = stream.set_nodelay(true) {
                tracing::debug!(%error,"无法启用 TCP_NODELAY");
            }
        }),
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown())
    .await?;
    Ok(())
}

// Security, body limits and transport policies surround every registered route.
fn http_app(state: AppState, routes: Router<AppState>) -> Router {
    let routes = routes
        .fallback(|| async { Error::not_found() })
        .layer(middleware::from_fn_with_state(
            state.clone(),
            http_layer::session,
        ))
        // Dynamic responses contain per-request fields and cannot reuse a
        // compressed body. Spend the compression budget on assets at build time.
        .layer(
            CompressionLayer::new()
                .gzip(true)
                .quality(CompressionLevel::Fastest),
        )
        .layer(DefaultBodyLimit::max(3 << 20));
    Router::new()
        .merge(routes)
        .route("/assets/{*path}", get(assets::serve))
        .route("/favicon.ico", get(assets::serve))
        .route("/healthz", get(|| async { "ok" }))
        .route("/readyz", get(http_layer::ready))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            Duration::from_secs(60),
        ))
        .layer(CatchPanicLayer::new())
        .with_state(state)
}
async fn shutdown() {
    #[cfg(unix)]
    {
        let mut stop = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("signal");
        tokio::select! {_ = tokio::signal::ctrl_c()=>{},_ = stop.recv()=>{}}
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}
