use sqlx::{
    PgPool,
    postgres::{PgConnectOptions, PgPoolOptions},
};
use std::{env, time::Duration};
pub async fn pool() -> Result<PgPool, Box<dyn std::error::Error>> {
    let options = PgConnectOptions::new()
        .host(&env::var("DB_HOST").unwrap_or_else(|_| "127.0.0.1".into()))
        .port(
            env::var("DB_PORT")
                .unwrap_or_else(|_| "5432".into())
                .parse()?,
        )
        .database(&env::var("DB_NAME").unwrap_or_else(|_| "chenjiabao_blog".into()))
        .username(&env::var("DB_USER").unwrap_or_else(|_| "chenjiabao_blog".into()))
        .password(&env::var("DB_PASSWORD")?)
        .application_name("chenjiabao");
    Ok(PgPoolOptions::new()
        .max_connections(
            env::var("DB_POOL_SIZE")
                .unwrap_or_else(|_| "16".into())
                .parse::<u32>()?
                .clamp(1, 200),
        )
        .acquire_timeout(Duration::from_secs(4))
        .idle_timeout(Duration::from_secs(180))
        .after_connect(|conn, _| {
            Box::pin(async move {
                sqlx::query("SET TIME ZONE 'UTC'").execute(conn).await?;
                Ok(())
            })
        })
        .connect_lazy_with(options))
}

// 保留现有 Drizzle 迁移时间和记录。只在显式 --migrate 下执行，跨实例互斥。
pub async fn migrate(pool: &PgPool) -> Result<(), Box<dyn std::error::Error>> {
    use sha2::{Digest, Sha256};
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(682146714)")
        .execute(&mut *tx)
        .await?;
    sqlx::raw_sql("CREATE SCHEMA IF NOT EXISTS drizzle; CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)").execute(&mut *tx).await?;
    let last: Option<i64> =
        sqlx::query_scalar("SELECT max(created_at) FROM drizzle.__drizzle_migrations")
            .fetch_one(&mut *tx)
            .await?;
    for &(stamp, name, sql) in MIGRATIONS {
        if last.is_some_and(|n| n >= stamp) {
            continue;
        }
        tracing::info!("执行迁移 {name}");
        sqlx::raw_sql(sql).execute(&mut *tx).await?;
        sqlx::query("INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ($1,$2)")
            .bind(hex::encode(Sha256::digest(sql)))
            .bind(stamp)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}
const MIGRATIONS: &[(i64, &str, &str)] = &[
    (
        1786178140085,
        "0000_tearful_cyclops",
        include_str!("../db/migrations/0000_tearful_cyclops.sql"),
    ),
    (
        1786247853938,
        "0001_classy_onslaught",
        include_str!("../db/migrations/0001_classy_onslaught.sql"),
    ),
    (
        1786264278404,
        "0002_charming_nehzno",
        include_str!("../db/migrations/0002_charming_nehzno.sql"),
    ),
    (
        1790838396930,
        "0003_lumpy_oracle",
        include_str!("../db/migrations/0003_lumpy_oracle.sql"),
    ),
    (
        1796486404062,
        "0004_wonderful_maria_hill",
        include_str!("../db/migrations/0004_wonderful_maria_hill.sql"),
    ),
    (
        1796487350370,
        "0005_lame_senator_kelly",
        include_str!("../db/migrations/0005_lame_senator_kelly.sql"),
    ),
    (
        1796560348401,
        "0006_stiff_cannonball",
        include_str!("../db/migrations/0006_stiff_cannonball.sql"),
    ),
    (
        1796560950563,
        "0007_melted_morgan_stark",
        include_str!("../db/migrations/0007_melted_morgan_stark.sql"),
    ),
    (
        1796561627729,
        "0008_lyrical_christian_walker",
        include_str!("../db/migrations/0008_lyrical_christian_walker.sql"),
    ),
    (
        1798243200000,
        "0009_plugin_event_outbox",
        include_str!("../db/migrations/0009_plugin_event_outbox.sql"),
    ),
    (
        1800000000013,
        "0013_plugin_runtime",
        include_str!("../db/migrations/0013_plugin_runtime.sql"),
    ),
];
