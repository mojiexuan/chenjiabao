# 码界轩

个人博客、作品集与内容后台。Rust 和 Axum 提供页面与 API，SQLx 访问 PostgreSQL，Askama 负责外层文档模板。访客页、个人中心、登录、后台列表和编辑表单都由服务端生成 HTML。浏览器脚本负责快捷搜索、主题切换、媒体浏览、编辑器及表单操作。

## 运行发布包

选择目标平台的一个可执行文件。模板、字体、图标、样式、脚本和建表 SQL 都已内嵌。目标机无需 Node.js、Rust 或静态目录。数据库、上传的媒体和密钥独立保存。

1. 准备 PostgreSQL 17，确保数据库可用并允许创建 `pg_trgm`。可选用仓库的 `docker-compose.yml`，先检查其中的宿主机数据路径和端口。
2. 按 [.env.example](.env.example) 注入环境变量，或在启动目录放置仅服务账号可读的 `.env`。进程环境变量优先。至少配置数据库、`NUXT_SESSION_PASSWORD`、`ADMIN_EMAIL` 和站点 URL。新站密钥可用 `openssl rand -hex 32` 生成。**从旧站升级请沿用原会话密钥**，评论邮箱的解密与检索依赖它。
3. 生产环境通过 HTTPS 访问。邮箱登录需要 SMTP，上传需要阿里云 OSS。未配置这些服务时仍能阅读已有内容。只有在本机 HTTP 调试时才使用 `NODE_ENV=development`，该模式在缺少 SMTP 时会向控制台打印验证码。
4. 先备份数据库，然后执行一次迁移。迁移通过事务、数据库锁及原 Drizzle 迁移表跳过已应用的版本。正常启动只启动服务，不自动修改表结构。

```sh
chmod +x ./chenjiabao
./chenjiabao --migrate
./chenjiabao
```

Windows 使用 `.\chenjiabao.exe --migrate` 和 `.\chenjiabao.exe`。默认地址为 `127.0.0.1:3000`。由反向代理处理 HTTPS、HTTP/2 或 HTTP/3。使用本机反代时，让代理覆盖 `X-Real-IP`，再启用 `TRUST_PROXY=true`，避免所有访客共用代理的限额。

**只启动主程序，允许服务账号再次执行同一个文件并创建匿名管道。** 默认配置下，主进程为评论、相册、友链和工具箱各启动一个业务子进程。每个激活的第三方 Wasm 插件另有独立子进程。所有子进程由主程序管理，无需配置额外端口或单独部署服务。Linux 需要可用的 `/proc/self/exe`。

请为工作进程预留进程名额、内存和 PostgreSQL 连接。默认每个服务实例的连接上限为主进程 16 个，四个业务进程各 4 个，合计 32 个。切换配置时新旧进程可能短暂并存。详见[业务进程与部署](docs/plugins.md#业务进程与部署)和 [Wasm 工作进程](docs/wasm-plugins.md#工作进程与部署)。

升级前请先按[备份和恢复手册](docs/reliability.md)验证备份。业务事件队列需要执行迁移 `0009`，可通过 Compose 的可选备份配置定时备份 PostgreSQL。

首次登录使用 `/login`。库内没有超级管理员时，配置的管理员邮箱通过验证后可进入 `/admin`。旧版 JWT Cookie 在切换后失效，用户需重新登录。账号、文章、评论和媒体引用沿用原库。

| 入口 | 用途 |
| --- | --- |
| `/healthz` | 进程存活检查 |
| `/readyz` | 数据库连接与用户表可读性检查 |
| `/me` | 个人资料、评论与登录设备 |
| `/admin` | 内容、素材、用户、站点管理 |
| `/admin/themes` | 超级管理员切换前台主题 |
| `/admin/themes/packages` | 在线安装、启用和卸载 ZIP 主题包 |
| `/admin/plugins` | 超级管理员管理插件、依赖与操作记录 |
| `/admin/plugins/monitor` | 进程资源、响应耗时、故障原因、退避与重启次数 |
| `/admin/plugins/packages` | 管理第三方 WebAssembly 插件、权限和事件记录 |
| `/admin/plugins/packages/{id}` | 已启用、未隔离且获授权的插件后台页，仅超级管理员可访问 |
| `/rss.xml`、`/feed.json`、`/sitemap.xml`、`/llms.txt` | 订阅和索引 |

后台左侧「系统」分组提供「插件管理」「第三方插件」「运行监控」和「主题管理」四个入口。首次安装插件时，进入「第三方插件」即可上传 ZIP 包。

## 切换主题

默认使用“宣纸”，保留原有界面。超级管理员打开 [主题管理](http://127.0.0.1:3000/admin/themes) 或在命令面板搜索“主题”，点击“启用”即可切换。内置的“青瓷”提供山水圆窗首页、独立页脚、左侧文章目录与插件样式。前台保留访客的深浅色偏好，后台界面保持原样。

运行 `./chenjiabao --list-themes` 查看当前程序包含的主题。数据库未保存选择或已保存的主题从新版移除时使用 `CMS_THEME`，默认 `paper`。在「主题管理 → 主题包」可在线安装、切换和卸载受限的 ZIP 主题，例如[靛青](examples/themes/indigo.zip)。主题包可选择内置布局并分别定义深浅色。新增模板或布局代码需要重新构建。见 [主题开发指南](docs/themes.md)。

## 内置插件

超级管理员打开 [插件管理](http://127.0.0.1:3000/admin/plugins)，或按 `Ctrl+K` 搜索“插件”。评论、相册、友链、工具箱、代码复制和相关推荐可以单独启用、停用和重启。展开“配置与依赖”可保存选项、恢复默认值、查看依赖和反向依赖。切换在本进程即时生效，已有请求正常完成。多实例通常在约 5 秒内同步。

业务子进程异常退出时，主站会撤下该插件及依赖它的扩展，其他插件继续工作。进程故障自动退避重试，重复故障会熔断。可以在[运行监控](docs/monitoring.md)中查看本机状态，也可在插件管理页手动重启。若写操作在中途断开，请先核实数据是否已保存，系统不会自动重放写请求。

运行 `./chenjiabao --list-plugins` 离线查看内置清单、启动环境限制和当前搜索服务。运行 `./chenjiabao --list-active-plugins` 会额外读取 PostgreSQL 中保存的插件状态。两个命令都不探测运行中实例的业务子进程。本机隔离状态请查看该实例的插件管理页。正式启动也会先读取数据库，确保已停用的插件不会意外开放。请先启动 PostgreSQL 并完成首次迁移。

部署时如需强制关闭某些功能，可在启动目录的 `.env` 中写入以下配置并重启服务。

```dotenv
CMS_DISABLED_PLUGINS=gallery,toolbox
```

管理中心无法解除部署限制。清空变量并重启后会沿用管理中心已保存的启停状态。停用保留数据和配置。如只想暂停新评论或友链申请，保留插件，在后台站点设置中关闭对应开关即可。所有内置插件随单个二进制文件发布。新增 Rust 插件需要重新构建，具体接口和示例见 [插件开发指南](docs/plugins.md)。

## 第三方插件

超级管理员进入 [第三方插件](http://127.0.0.1:3000/admin/plugins/packages) 或按 `Ctrl+K` 搜索“插件包”。上传 [阅读小记 1.0.0](examples/plugins/reading-note-v1.zip)，点击「检查插件包」，核对来源、摘要和权限后确认安装。刷新文章页即可看到正文下方的阅读提示。上传 [2.0.0](examples/plugins/reading-note-v2.zip) 并确认升级，可在线替换同一插件。安装和升级都无需重新编译或重启服务器。

支持[离线签名、可信公钥与上一版本回退](docs/plugin-upgrades.md)。默认兼容已有未签名插件。需要强制验签时先完成存量包的迁移。

**安装和升级只接受 ZIP 文件。** 压缩包最大 96 KiB，根目录只能包含 `manifest.json` 和 `plugin.wasm`。数据库中已安装的旧 JSON 包可以继续使用。停用保留插件包，卸载会删除插件包。

API 1 接收当前页的公开标题和路径，返回纯文本。试用 [API 2 扩展](docs/plugin-api-v2.md) 时上传 [站点速览](examples/plugins/site-digest.zip)。首次安装默认不勾选任何权限。可分别授权读取站点简介、公开文章标题和路径、展示组件、提供后台页、订阅文章变更、新评论和友链申请。展开「管理权限」可随时调整。

插件包、授权和运行记录保存在 PostgreSQL。主进程负责筛选数据、渲染 HTML 和缓存输出。Wasm 工作进程运行内置 WebAssembly 解释器，插件无法直接访问文件、网络、数据库或 WASI。前台命中插件片段缓存时直接复用 HTML。插件执行失败、调用超时或工作进程异常退出时，管理页会显示隔离原因和恢复操作，依赖它的插件也会暂停。请仅安装可信来源的插件，详见[插件包开发与故障恢复](docs/wasm-plugins.md)。

新扩展可参考 [插件 SDK](docs/plugin-sdk.md) 和 [站点节拍示例](examples/plugins/site-pulse.zip)。私有存储、定时任务、公开 HTML 与 JSON 路由、文章分享区域覆盖都需要对应授权。升级前执行迁移 `0013`。开发工具仅在构建插件包时使用。

匿名页面的 HTML 缓存、压缩协商、并发和持续负载验证方法见[性能与本地压测](docs/performance.md)。

## 从源码构建

[单文件构建与校验](docs/build.md)包含两个平台的构建方法、校验步骤及只读 CI。工作流仅做验证和按需打包，不创建 GitHub Release，不部署站点。

使用稳定版 Rust（2024 edition）及 Node.js 24 和 npm。Node.js 只用于构建和回归测试。构建脚本会在 Cargo 输出目录生成并嵌入资源。

```sh
npm --prefix ui ci
cargo build --locked --release
```

当前平台的产物在 `target/release/`。Linux x86-64 静态构建可使用 `rustup target add x86_64-unknown-linux-musl` 后在具备 musl C 工具链的环境执行 `cargo build --locked --release --target x86_64-unknown-linux-musl`。跨平台时也可使用安装好 Zig 和 cargo-zigbuild 的构建机。

Windows x64 可用以下 PowerShell 命令将 MSVC 运行库静态链接进程序。环境变量仅对当前终端生效。

```powershell
$env:Path = "$HOME\.cargo\bin;$env:Path"
$env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS = "-C target-feature=+crt-static"
cargo build --locked --release --target x86_64-pc-windows-msvc
```

构建完成后，文件位于 `target/x86_64-pc-windows-msvc/release/chenjiabao.exe`。

## 回归测试

```sh
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
export TEST_PG_BIN=/usr/lib/postgresql/17/bin
node tests/run.mjs
TEST_BROWSER=chrome node tests/run.mjs
```

设置 `TEST_PG_BIN` 为包含 initdb 和 pg_ctl 的 PostgreSQL 目录，并以能运行 initdb 的非 root 用户执行。浏览器测试使用本机 Chrome 或将 `TEST_BROWSER` 设为 `msedge`。两个测试模式都会创建新的临时库和独立的程序目录，结束后清理。指定发布包可执行 `node tests/run.mjs ./target/release/chenjiabao`。不连接项目的实际数据库、SMTP 或 OSS。

已设置 `TEST_PG_BIN` 后，可以用 `node tests/bench.mjs <原程序路径> <新程序路径>` 在独立临时数据库中比较两个构建。请使用相同优化配置。脚本按轮次交换测试顺序，记录预热后的完整 HTTP 响应时间与响应大小。

设置 `BENCH_BUSINESS=1` 可加入相册、友链、关于页及四个业务模块的公开 API。此模式会填入示例内容并校验返回值。以下命令以 64 个并发连接对比迁移前后的版本。

```sh
BENCH_BUSINESS=1 BENCH_CONCURRENCY=64 node tests/bench.mjs ./previous ./chenjiabao
```

## 维护

- [架构与扩展边界](docs/architecture.md) 介绍数据访问、缓存、认证、主题和功能模块。
- [设计规范](docs/design-system.md) 和 [胶囊按钮](docs/capsule-alignment.md) 记录视觉语言和组件约定。
- 内置业务插件采用独立进程前的第八阶段回退点为 [881f9b0](https://github.com/mojiexuan/chenjiabao/commit/881f9b0b8afc6987dd4b064d0613426f86fa823e)。数据库结构和插件包格式相同。回退后第三方 Wasm 仍独立运行，四个业务模块将回到主进程。
- 第三方插件采用独立工作进程前的第七阶段回退点为 [85bf626](https://github.com/mojiexuan/chenjiabao/commit/85bf626)。该版支持相同的 ZIP 格式和插件 API，回退后第三方 Wasm 会在站点主进程内执行。
- ZIP 在线安装和故障隔离引入前的第六阶段回退点为 [6f72886](https://github.com/mojiexuan/chenjiabao/commit/6f72886e161d4fa1ff3ac12864987986fa7a8aee)。回退前先卸载所有已安装或升级为 ZIP 的插件，包括已停用的插件。旧 JSON 包的状态记录也可能发生变化，建议恢复与旧程序匹配的插件配置备份。见 [同步与回退步骤](docs/wasm-plugins.md#数据同步与回退)。
- 第三方插件引擎引入前的第四阶段回退点为 [def8e94](https://github.com/mojiexuan/chenjiabao/commit/def8e947418af1508e2f08e4d8e28b5bac6f564e)。第四阶段不执行数据库中的第三方包。重新升级前请检查依赖配置。
- 插件管理中心引入前的第三阶段回退点为 [a71d558](https://github.com/mojiexuan/chenjiabao/commit/a71d5586f9f8c6d5c8c25cf1a3704d1866b911e2)。第三阶段会忽略数据库内的插件设置。回退前用 `CMS_DISABLED_PLUGINS` 明确指定需要继续停用的插件。
- 主题引擎引入前的第二阶段回退点为 [e7b87fb](https://github.com/mojiexuan/chenjiabao/commit/e7b87fb7f2f5e38ffc604640d6df59cfd7c12784)。选择的主题 ID 记录在现有站点设置表，旧版会忽略这个键。
- 业务插件拆分前的第一阶段回退点为 [9376317](https://github.com/mojiexuan/chenjiabao/commit/93763170ade3980e61c45512ae82277972e2fb9c)。回退前从 `CMS_DISABLED_PLUGINS` 移除旧程序不认识的四个业务插件 ID。
- 微内核重构前的 Rust 回退点为 [080e1ca](https://github.com/mojiexuan/chenjiabao/commit/080e1ca18e7b557aee28a8bf00f98a8a62623d48)。本阶段没有数据库结构变更。
- 迁移前的 Nuxt 回退点为 [7e54fb3](https://github.com/mojiexuan/chenjiabao/commit/7e54fb349f963515ed10ee85c39c8820456ca301)。可用 `git worktree add --detach ../chenjiabao-nuxt 7e54fb3` 在旁边检出旧版。Git 只恢复代码，运营数据和上传文件需要独立备份。
