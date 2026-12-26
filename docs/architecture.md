# 架构与扩展边界

## 一次请求

`src/plugins.rs` 声明内置插件，`src/kernel/` 在监听端口前解析依赖、装配路由、事件监听器和文章渲染函数，并选择搜索服务。`src/main.rs` 对已装配的路由统一应用 HTTP 中间件。静态资源和健康检查单独挂载。动态请求经过 `src/http_layer.rs`，解析会话、权限、CSRF、站点设置和安全响应头。前台与后台在服务端直接调用查询函数，避免向本机再发一次 HTTP 请求。

| 路径 | 责任 |
| --- | --- |
| `src/kernel/`、`src/plugins.rs` | 原生插件注册中心、事件总线、SSR 扩展点、插件装配清单 |
| `src/pages.rs`、`templates/document.html` | Askama 文档、资源版本、图标、公共错误页 |
| `src/site/`、`templates/site/` | 前台导航、卡片、文章、目录、评论树、搜索结果片段、SEO |
| `src/account/`、`templates/account/` | 邮箱验证码、会话、个人中心、评论和友链申请、邮件及 OSS |
| `src/admin/` | 后台布局、通用控件、页面、校验、批量写入及 JSON API |
| `src/content/` | 公开查询、分页、上下篇、评论、导出，供页面与公开 API 共用 |
| `src/markdown.rs`、`src/syndication.rs` | Markdown、语法高亮、分享图、站点地图和订阅 |
| `db/migrations/`、`src/db.rs` | 原数据库结构及有序迁移记录 |
| `ui/build.mjs`、`build.rs` | 构建 Tailwind、字体子集、Lucide、浏览器脚本，生成 Rust 内嵌资源表 |

外层文档由 Askama 转义。组件使用 Rust 函数与编译期模板组合，动态文本和属性经 `esc` 转义，外部链接另行校验。将 `safe` 限于受信任的渲染结果。后台统计代码拥有在访客页执行脚本的能力，应只交给受信任的站点管理员。

## 登录与请求保护

- 邮箱验证码有效期 10 分钟。注册、登录和角色分配在数据库事务内完成。生产环境要求有效的管理员邮箱。登录会话有效期 30 天，数据库保存令牌摘要。设备退出与注销立即作用于后续认证查询。
- 浏览器会话保存在 `mjx_session`，设置 HttpOnly、SameSite=Lax，生产模式附加 Secure。独立的 CSRF Cookie 与会话绑定。页面提供隐藏字段和 meta 标签，`assets/base.js` 在同源写请求附上 `X-CSRF-Token`。程序式浏览器客户端也可用 `GET /api/auth/session` 读取响应头和初始 Cookie。
- 非浏览器脚本可在不携带 Cookie、Origin 和 Sec-Fetch-Site 的请求上显式发送 `X-Auth-Mode: bearer`。对 `POST /api/auth/verify-code` 也须带该头才能从响应取得 token，后续发送 `Authorization: Bearer <token>`。不要把会话令牌放在 URL、日志或 localStorage。
- 服务只信任显式启用且来自回环地址的反向代理提供的 `X-Real-IP`。多机代理应按部署拓扑另行配置可信范围。
- 从旧站迁移保留 `NUXT_SESSION_PASSWORD`。评论邮箱仍使用原有加密格式及检索摘要。旧站浏览器 Cookie 需由用户重新登录刷新。

## 性能与部署

- 编译时生成带内容版本的 CSS、JS 和字体，文本静态资源预生成 Brotli 与 gzip。字体按 Unicode 范围加载。CodeMirror、文章增强和媒体浏览单独加载。动态页面使用 gzip 和私有缓存策略，避免跨用户复用带 Cookie 或 CSRF 的 HTML。
- 公共查询缓存最多约 32 MiB，TTL 为 5 秒。同一键的并发缺失合并计算。后台内容、评论与友链的成功写入使本进程公开缓存失效。定时发布和其他进程的更新可能有约 5 秒的可见延迟。文章浏览计数单独进行，防止缓存命中跳过计数。
- Markdown 按文章 ID 和更新时间缓存渲染结果，预算约 32 MiB。高亮和分享图由阻塞线程执行，信号量限制同时运行的计算任务。分享图另有缓存。SQLx 连接池大小由 `DB_POOL_SIZE` 设置，每个实例独立计数。
- Redis 7 可选，用于多实例共享限流和浏览去重。Redis 失效时回退到进程内计数。启动时无法连接的实例需要重启才能重新建立 Redis 连接。编辑站点与阅读站点共用 PostgreSQL 和 OSS。
- 单文件适合滚动替换。高可用需要多实例、负载均衡和可恢复的数据库。发布前执行一次迁移，用 `/readyz` 控制接入流量，先摘流再发 SIGTERM。做容量评估时使用接近生产的文章长度、并发量、网络和缓存命中率，分别看首字节时间、浏览器 LCP 和错误率。

## 主题与功能扩展

第一阶段通过 [原生插件接口](plugins.md) 扩展服务和文章页面。插件在启动时装配，默认保留现有主题。样式维护分三层。

1. 在 `assets/css/tokens.css` 定义色板、字体和几何尺寸。用 `assets/css/base.css` 中的 `:root` 和 `.dark` 映射语义变量。
2. 按钮、表单、状态和正文排版分别由 `components.css`、`tool-ui.css`、`prose.css` 复用。页面使用语义类和变量，避免在模板里复制色值。
3. 结构调整优先修改 `src/site/components.rs`、`src/site/cards.rs`、`src/admin/ui.rs` 与对应模板，数据访问留在业务模块。

下一阶段拆分文章、评论、相册等业务时，要同步处理导航可见性、权限和数据依赖。多主题可以由命名空间选择器覆盖语义变量，独立主题包需要动态模板加载器。第三方运行时插件还需要独立的权限、资源预算、版本管理和卸载机制。
