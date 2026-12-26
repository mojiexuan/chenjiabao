# 码界轩开发约定

- 阅读 [架构](docs/architecture.md) 和 [设计规范](docs/design-system.md)。保持 Rust 服务端渲染，首屏内容和导航在完整 HTML 中输出。脚本用于渐进增强。
- 原子色值集中在 `assets/css/tokens.css`，语义映射在 `assets/css/base.css`，按钮与表单复用 `components.css` 和 `tool-ui.css`。前台和后台组件分别维护在 `src/site` 和 `src/admin`。
- 从工作区根目录运行 `npm --prefix ui ci` 和 `cargo build --locked`。资源由 Cargo 构建脚本生成并嵌入。不要提交 node_modules、target、dist、.env 或本地测试库。
- 新增数据库变更追加 SQL 并在 `src/db.rs` 注册，保留已有迁移的时间戳和内容。始终使用绑定参数。用户内容按输出上下文转义。不要将个人数据或令牌混入公共缓存。
- 提交前运行 README 中的格式检查、Clippy 和测试。集成测试使用 `tests/run.mjs` 创建的临时库。
