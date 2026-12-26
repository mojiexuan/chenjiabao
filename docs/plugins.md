# 第一阶段插件开发指南

当前二进制文件把可信的 Rust 模块编译在一起。运营者可以通过启动配置启停可选项。新增 Rust 扩展后需要重新编译。默认配置保持原站点的页面、权限、URL 和订阅接口，数据库结构不变。

## 检查与启停

```sh
./chenjiabao --list-plugins
CMS_DISABLED_PLUGINS=article.related,article.copy-code ./chenjiabao --list-plugins
```

Windows 用 `.\chenjiabao.exe --list-plugins`。命令加载工作目录的 `.env` 和进程环境，打印版本、API 级别、依赖、状态和搜索服务，随后退出。检查过程无须数据库连接。将配置持久化到启动环境后重启服务，清空配置并重启即可恢复默认值。多实例需使用一致的配置。

| 注册 ID | 用途 | 停用条件 |
| --- | --- | --- |
| `cache` | 订阅成功写入事件并清理本机公开数据和分享图缓存 | 必需 |
| `content` | 公开数据、查询、预览和导出 | 必需 |
| `site` | 访客页面、搜索片段及文章渲染 | 必需 |
| `account` | 登录、会话、个人中心、上传和访客提交 | 必需 |
| `admin` | 后台页面与管理 API | 必需 |
| `syndication` | RSS、站点地图、分享图等 | 必需 |
| `search.postgres` | 默认 PostgreSQL 搜索实现 | 另一个已编入的服务已通过 `CMS_SEARCH_PROVIDER` 选中 |
| `article.copy-code` | 给代码块附加复制按钮 | 可停用 |
| `article.related` | 在文章底部显示相关推荐 | 可停用 |

停用文章扩展只影响页面渲染。原始 Markdown、公开 API 的正文、相关推荐数据、后台编辑器和评论记录都保留。当前没有插件目录扫描、后台上传、热卸载或 WASM 运行时。

## 新增一个内置扩展

在 `src/plugins.rs` 的 `PLUGINS` 列表中添加声明。下面的扩展给文章正文末尾插入一个原文链接。它依赖 `site`，优先级为 200。

```rust
Plugin::native("article.source", &["site"], |r| {
    r.slot(Slot::AfterContent, 200, |article| {
        format!(
            r#"<p class="prose-column text-muted"><a href="{}">查看原文</a></p>"#,
            crate::esc(article.canonical)
        )
    });
    Ok(())
}).optional(),
```

较大的实现放入独立模块，注册表只引用函数名。当前接口的回调是函数指针。原生扩展与宿主共享进程权限，只编入经过审查的代码。模板使用完整 Tailwind 类名并复用现有语义色，构建步骤扫描 Rust 和模板文件。HTML 输出需转义动态文本和属性，用户提供的 URL 还需校验协议。

## 装配和冲突规则

`Registry::build` 在绑定监听端口前验证插件 ID、API 版本和依赖图。必需项被停用、未知 ID、缺失依赖或循环依赖都会中止启动。每轮优先选择声明顺序最靠前、依赖已经满足的插件。注册阶段有路由冲突或组件覆盖冲突时，丢弃整个候选结果并报错。运行期间处理请求无需遍历插件清单。

| 扩展接口 | 调用约定 |
| --- | --- |
| `mount` | 注册 Axum 路由。主程序统一添加会话、CSRF、超时和其他中间件。管理端使用现有 `/admin`、`/api/admin` 约定并在处理器中检查权限 |
| `on` | 按主题订阅提交后的同步通知。数据库失败时不发成功通知 |
| `filter_article` | 按顺序处理经过 Markdown 渲染的 HTML。返回 `None` 复用输入，`Some(String)` 传给下一个过滤器 |
| `slot` | 在 `BeforeContent`、`AfterContent`、`AfterArticle` 之一追加服务端渲染的 HTML |
| `override_share` | 文章分享区只允许一个替代实现。没有覆盖或回调发生可捕获 panic 时使用原始组件 |
| `search_provider` | 用注册 ID 标识搜索实现。启动时选择一个，公开 JSON 和搜索片段共用原有的校验、限流及服务 |

事件、过滤器和插槽的优先级数值越小，调用越早。同优先级保留注册顺序。各扩展点只调用关联的回调。事件监听器、文章过滤器和插槽发生可捕获 panic 时记录插件 ID 并跳过该次回调。搜索实现的正常错误返回调用方。原生代码仍可能阻塞或终止进程，第三方隔离需要后续独立设计。

## 写入事件与缓存

成功提交后用 `state.emit(...)` 发送 `AdminChanged`、`CommentCreated` 或 `LinkSubmitted`。后台变更携带资源名和可选 ID。评论事件携带文章 ID、评论 ID 和审核状态。事件不附带完整请求、邮箱或令牌。缓存订阅在普通回调之前同步执行，随后发起的请求可以重新读取内容。该总线仅在进程内分发，其他实例遵循已有的 5 秒公开数据缓存过期策略。

回调应短小。需要跨进程投递、持久化重试或长时间执行的工作需要单独的队列机制。请求状态与公开缓存使用共享只读引用，评论翻页和文章页面扩展不会修改缓存中的原始数据。

## 验证

`cargo test --locked` 覆盖依赖、冲突、顺序、故障回退、搜索替换和事件驱动的缓存失效。`node tests/run.mjs` 在隔离库中用同一个程序分别启动默认配置和关闭两项文章扩展的配置，核对 HTML、原始 API 及权限。浏览器回归与基准命令见 [README](../README.md)。
