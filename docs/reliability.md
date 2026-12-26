# 事件投递与备份恢复

## 升级

使用 PostgreSQL 17。先备份，暂停写入，再执行一次 `./chenjiabao --migrate`。迁移 `0009` 从已有插件授权和版本匹配的回执记录建立订阅表，保留已有回执。等所有实例切换完成再恢复写入。旧版直接在内存分发事件，也不会同步新订阅表。混用期间由旧版处理的写入没有持久化保证。回退时配合恢复同一时点的数据库，避免旧版变更授权后留下过时的订阅。

## 业务事务与投递

| 主题 | 产生条件 | 载荷 |
| --- | --- | --- |
| `posts.changed` | 文章新建、编辑、切换状态、删除及非空批量操作 | 单条含文章 ID，批量只发一次，省略 ID |
| `comments.created` | 前台评论、回复及后台管理员回复 | 评论 ID、文章 ID、是否已通过 |
| `links.submitted` | 前台友链申请 | 仅主题 |

每次写入按 `plugin_event_subscriptions` 中的实际授权，在同一事务里为每个匹配的插件插入一条 `plugin_event_outbox` 记录。入队失败会回滚业务数据。无匹配订阅时没有队列记录。后台审核、浏览计数、手工 SQL 和定时发布到点均不生成这些事件。通知邮件和 OSS 清理沿用原有流程，不在这个队列内。

提交后本机原生事件同步清理缓存，其他副本的公开缓存最长约 5 秒过期。业务子进程的回传只触发本机回调、唤醒消费，不再入队。主进程启动时就会检查任务，有可运行订阅时空闲期间每秒检查一次。即使回复丢失，已提交任务仍可处理。

每个实例一次领取一条任务。使用 `FOR NO KEY UPDATE SKIP LOCKED` 锁定对应订阅和首条任务，在有界的 Wasm 调用和回执写入期间持有一条连接。调用前检查插件、授权版本、实际权限及隔离状态。回执写入和队列删除原子提交，保留每个插件最近 10 条回执。进程崩溃或数据库断连时未完成的事务回滚。恢复后可能再次调用同一纯计算回调，已确认的任务不会重复追加回执。客户端重复提交的两次业务写入仍是两个事件。

自动恢复仅更新激活版本，保留同一授权下的待处理事件与回执。进程通信中断时，未收到回执的任务会在恢复后重试。更新插件、保存授权、手动重启、停用或卸载会在同一个控制事务里清空旧授权的积压任务和回执。插件自身回调失败时写入失败回执并隔离。所有实例均无法运行该授权版本时，后续任务保留到恢复或更换授权。应监控积压量和磁盘容量，及时修复或停用故障插件。

### 排查与重试

数据库连接异常时，消费者等待 2 秒再检查。回执保存失败或载荷损坏时，任务按 1、2、4、8、16、32、64 秒延迟重试。连续失败 8 次后置 `available_at` 为空，保留记录供排查，后续任务可继续。用以下查询检查积压。

```sql
SELECT plugin_id, epoch, count(*) AS queued, min(created_at) AS oldest,
       count(*) FILTER (WHERE available_at IS NULL) AS paused
FROM plugin_event_outbox GROUP BY plugin_id, epoch ORDER BY oldest;

SELECT id, plugin_id, epoch, payload->>'topic' AS topic, attempts, created_at
FROM plugin_event_outbox WHERE available_at IS NULL ORDER BY id LIMIT 50;
```

核对数据库日志、插件状态、授权版本及回执格式，修复原因后在 `psql` 中按实际任务编号重新排队。更新条件仅允许重试暂停的单条任务。不要改动订阅、授权版本或事件内容。

```sql
\prompt '暂停任务的 ID ' job
UPDATE plugin_event_outbox SET attempts = 0, available_at = now()
WHERE id = :'job'::bigint AND available_at IS NULL RETURNING id, plugin_id;
```

## 启用自动备份

Rust 服务仍只需一个可执行文件。自动备份默认关闭。仓库的 Docker Compose 可选服务使用 PostgreSQL 17 镜像内的客户端和 `ops/postgres.sh`。先确认两个服务的 `/db_back` 指向同一受限目录，预留足够空间。该服务连接 Compose 内的 `postgres`，外部数据库请使用下方独立脚本方式。

```sh
docker compose --profile backups up -d backup
docker compose --profile backups logs --tail 20 backup
docker compose --profile backups stop backup
```

第一条启动后立即执行一次，第二条查看日志，第三条仅在要暂停自动备份时执行。默认每次成功后等待 86400 秒，失败后等 300 秒再试。可在 `.env` 设置 `BACKUP_INTERVAL_SECONDS`（最少 60）和 `BACKUP_RETENTION_DAYS`（默认 14，正整数）。只在新备份验证成功后清理本库超过保留天数的完整目录，按 `find -mtime` 的整天数判断。监控最近一次成功时间和剩余空间，容器存活并不代表备份成功。

备份使用 `pg_dump` 自定义归档，写入私有临时目录，生成 SHA-256 校验文件，核对摘要并用 `pg_restore` 完整读取归档后才发布目录。目录名含数据库名、UTC 时间和随机后缀。迁移记录、用户、会话、插件、回执和队列一起备份。校验和能发现意外损坏。请只恢复可信归档，限制访问并将备份加密后复制到异地。另行保护数据库角色与授权、原始 `NUXT_SESSION_PASSWORD`、其他密钥、OSS 文件及匹配的程序版本。两次成功备份之间的写入仍可能丢失。

使用外部 PostgreSQL 时，在独立备份主机上提供 POSIX sh、PostgreSQL 17 的 `pg_dump`、`pg_restore`、`createdb`、`mktemp`、`sha256sum` 和支持 `-maxdepth` 的 `find`。通过 libpq 设置 `PGHOST`、`PGPORT`、`PGUSER`、`PGDATABASE` 和受限的 `PGPASSFILE`，为 `BACKUP_DIR` 指定私有绝对目录。脚本只接受 1–63 位字母、数字或下划线组成的数据库名。不读取项目 `.env`。运行 `sh ops/postgres.sh schedule`，或由系统定时任务调用 `sh ops/postgres.sh backup`。每个目标目录只运行一个调度器。

## 恢复到全新数据库

在隔离环境定期做恢复演练。下列示例手动创建备份，再使用它输出的目录名。灾后恢复请直接使用已有归档名。独立脚本可将命令前缀 `docker compose --profile backups run --rm backup` 换为 `sh ops/postgres.sh`。

```sh
archive=$(docker compose --profile backups run --rm backup backup)
docker compose --profile backups run --rm backup verify "$archive"
docker compose --profile backups run --rm backup restore "$archive" restore_check
```

1. 恢复账号需要建库权限及创建所需扩展的权限。脚本先验证归档，然后用 `template0` 建立 UTF-8、C 排序规则的新库，库名必须以 `restore_` 开头。已有数据库、源库和路径名都会被拒绝。恢复使用单事务，省略原所有者和授权。失败时可能留下空库，重试用新名称。脚本不会清库、切流或更改应用配置。
2. 检查新库的迁移记录、文章与评论数、插件状态及待处理任务。用匹配版本和原密钥在隔离环境指定新的 `DB_NAME`，验证 `--list-active-plugins`、`/readyz` 和关键页面。演练时禁用外发邮件与 OSS 凭据。启动 Web 服务会消费新库的待处理任务。
3. 正式切换前暂停所有实例的写入，保留原库及当下备份，核对恢复点之后需补录的变更和已撤销的会话，配置应用角色权限。确认后统一切换实例和自动备份目标。观察错误、回执和积压量。若需切回，先停写并核对切换后的增量数据。

## 自动化验证

`node tests/run.mjs` 在临时库内验证写入回滚、回执故障、退避、重启、双实例消费和授权失效。下列命令在独立容器的内存盘上验证旧订阅迁移、备份、恢复、防覆盖、损坏检测、调度和清理。仅挂载只读脚本和迁移文件。

```sh
docker run --rm --network none --user postgres --read-only --tmpfs /tmp \
  -v "$PWD/ops:/ops:ro" -v "$PWD/db/migrations:/migrations:ro" \
  -v "$PWD/tests/backups.sh:/test.sh:ro" --entrypoint /bin/sh postgres:17-alpine /test.sh
```
