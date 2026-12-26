# 插件 SDK 与 API 2 扩展

用 [站点节拍](../examples/plugins/site-pulse.zip) 可以验证一个计数器怎样跨请求、跨重启保留数据。它按计划更新计数，提供一个页面、一个 JSON 接口和一个后台页，也可单独授权它替换文章分享区。站点只需运行已迁移的单个可执行文件。SDK 和编译器只在插件开发机使用。

## 从源码到上传

项目根目录下使用 Node.js 22.15 或更新版本和 npm 10 或更新版本。构建和测试只需安装 `sdk` 的开发依赖。

```sh
npm --prefix sdk ci --ignore-scripts
npm --prefix sdk test
node sdk/cli.mjs init ext.my-pulse my-pulse
node sdk/cli.mjs build my-pulse my-pulse.zip
```

修改生成目录中的 `manifest.json` 和 `plugin.ts`。脚手架还包含 [ABI 适配器](../sdk/pulse/entry.ts) 和 [AssemblyScript 工具函数](../sdk/pulse/sdk.ts)。构建命令使用锁定版本的 AssemblyScript，保留偏移 32768 起的输入缓冲区，把分配器初始化放在每次受限的 `render` 中，再调用通用打包工具输出 ZIP 和 SHA-256。目标目录与 ZIP 均不会覆盖已有同名项。只构建自己信任的本地源码。

如需核对仓库中的示例，可执行 `node sdk/cli.mjs build sdk/pulse pulse-local.zip`。SDK 测试会比较构建产物与仓库中的 ZIP，也会实际运行自定义的 `plugin.ts`。最终的格式、预算和输出校验由宿主完成。

1. 升级宿主时先备份 PostgreSQL，再按部署流程执行 `./chenjiabao --migrate`。迁移 `0013_plugin_runtime` 创建插件存储与任务表。
2. 超级管理员在 `/admin/plugins/packages` 手动上传 ZIP，核对来源、摘要、路径、执行间隔和权限。检查阶段只传模拟输入，丢弃结果。确认安装时只勾选「开放页面和接口」「执行定时任务」「读写插件专属数据」即可验证计数。
3. 安装后稍候几秒，刷新管理页查看上次完成时间及备注。打开 `/plugins/ext.my-pulse/status` 和 `/api/plugins/ext.my-pulse/status` 检查同一个计数。直接安装仓库中的示例时，把 ID 换成 `ext.site-pulse`。授权前的地址返回 404。
4. 可选勾选「替换文章分享区」「展示自定义组件」「添加后台页面」。访问文章和管理页，核对指标。撤销分享区权限后恢复原有分享按钮。发布下一版时保留 ID、提高版本号、换新的 ZIP 文件名，再手动上传。

## 编写处理函数

[示例源码](../sdk/pulse/plugin.ts) 的 `handle(request: Request): string` 返回紧凑 JSON，返回空字符串表示无输出。接口是 [API 2](plugin-api-v2.md) 的增量扩展，兼容原来的 API 1 和 API 2 包。已有的输入上限 4096 字节、输出上限 2048 字节、单次调用时间和指令预算保持不变。

输入满足字节限制时，仍可能耗尽指令预算。此 SDK 为小型插件设计，在模拟的近 4 KiB 输入上，整段 UTF-8 解码和反复查找字段可能超过 200,000 个 fuel 单位。增加数据权限前，请用最长预期标题、列表和存储值在宿主上验证，必要时改为在字节缓冲区中只解析所需字段。

| 调用 | 用途 |
| --- | --- |
| `request.kind`、`request.title`、`request.path`、`request.topic` | 获取入口、标题、规范化路径和事件主题 |
| `request.allows('storage.private')` | 检查本次调用的实际授权。任一权限都可以单独撤销 |
| `request.stored('count', '0')` | 获取自己的字符串值，缺少该项或未授权时使用给定默认值 |
| `request.raw` | 宿主生成的紧凑 JSON。需要其它字段时使用适合 Wasm 的解析器 |
| `text(value)`、`metric(label, value)`、`quote(value)` | 生成转义后的文本、指标和 JSON 字符串字面量。指标需授权 `ui.components` |
| `new Fields().set('count', '1').save('完成')` | 定时任务返回新映射和备注。更新会整体替换旧映射 |
| `new Fields().set('count', '1').json()` | 返回公开接口的 JSON 对象 |

### 清单

```json
{
  "id": "ext.my-pulse",
  "name": "站点节拍",
  "version": "1.0.0",
  "api": 2,
  "slot": "article.share",
  "requires": [],
  "permissions": ["routes.public", "storage.private", "tasks.interval", "override.share"],
  "routes": ["status"],
  "intervalSeconds": 300
}
```

不需要路由时同时去掉 `routes.public` 和 `routes`。不需要定时任务时同时去掉 `tasks.interval` 和 `intervalSeconds`。不替换分享区时去掉 `override.share` 并选择普通插槽或 `none`。权限声明只用于申请，宿主在调用时检查本次激活的实际授权。

### 独立页面和接口

`routes.public` 允许 1 至 4 个互不重复的路由名。名称必须匹配 `^[a-z][a-z0-9-]{0,31}$`。宿主只为该 ID 挂载两类只读入口，支持 GET 和相应的 HEAD。未声明、未授权、停用、隔离、路径编码不规范或插件返回空字符串时，对应入口不可用。

| 路径 | 输入 kind | 输出 |
| --- | --- | --- |
| `/plugins/{id}/{route}` | `route` | 按普通组件规则返回 `text` 或获授权的 `components`，宿主转义并生成站点页面 |
| `/api/plugins/{id}/{route}` | `api` | 只允许 `{"json":{"count":"2"}}` 这样的对象，宿主以 `application/json` 返回内层对象 |

两个入口都提供插件名称、规范化路径和按授权筛选的数据。宿主不会向插件提供 Cookie、身份、请求头、查询参数或请求体。插件无法注册其它 URL、指定状态码、重定向或设置响应头，公开读取不会触发写入。

需要私有存储时，独立页面、JSON 接口和插件后台页最多等待 1 秒读取数据。暂时无法读取或数据与当前授权版本不一致时返回 HTTP 503，客户端可稍后重试。嵌在首页和文章页的可选组件使用 100 毫秒的读取时限，超时就跳过该组件。

### 存储与定时任务

授权 `storage.private` 后，页面、后台、公开接口和定时任务的 `data.storage` 包含本插件的字符串映射，初始为空对象。事件仍只收到事件数据。数据库不可用时跳过依赖该存储的渲染。缓存按存储内容区分，任务提交后下一次读取即可看到更新。**插件可以把自己的数据展示给所有访客。** 请勿存放密码、访问令牌或其他秘密。

`tasks.interval` 需要 60 到 86400 秒之间的整数间隔。任务输入示例为

```json
{"kind":"task","title":"","path":"","permissions":["storage.private","tasks.interval"],"data":{"storage":{"count":"1"}},"timestamp":1700000000}
```

`timestamp` 是数据库的 Unix 秒数。任务只获得时间和自己的授权数据。可返回空字符串、仅含备注的 `{"text":"完成"}` 或 `{"storage":{"count":"2"},"text":"已更新"}`。备注最多 512 字节，管理页显示最近一次的执行结果。只有获准的任务能更新本插件存储，不能执行 SQL。键沿用路由名称格式，值为不含控制字符的字符串。至多 16 项，紧凑 JSON 的 UTF-8 编码总计至多 1024 字节。省略 `storage` 保持原值，返回空映射即清除。越权、非法或超限输出会隔离插件，整次更新回滚。

安装、升级、启用、重启插件或保存权限后，已启用且有任务授权的插件在下一轮调度时执行一次。调度器约每 3 秒检查到期项。服务重启沿用数据库记录，停机期间错过多轮也只补一次。多个实例通过 PostgreSQL 行锁跳过正在执行的任务，计数、备注和下一次执行时间在同一个事务提交。进程中断时未提交的执行可重试。资源繁忙会延后执行。停用或撤权保留映射并阻止旧授权继续访问，重新授权后可恢复。卸载同时删除映射和任务。备份恢复须同时包含 `plugin_runtime`、插件包及对应授权记录。

### 文章分享区

`article.share` 和 `override.share` 配套声明。最多一个已启用的第三方插件可获得该权限。宿主通过原有的 `page` 输入调用插件，把通过校验的文本或组件放在原文章标签、导出和分享操作的位置。原生分享扩展优先。未授权、输出为空、超时或隔离时保留站点原有实现。插件无法借此更改文章正文、导出接口、账号逻辑或后台权限。
