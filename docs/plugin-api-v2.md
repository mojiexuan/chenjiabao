# 插件扩展 API 2

从源码创建新插件可参考 [SDK 与扩展指南](plugin-sdk.md)。其中包含可直接构建和上传的定时计数示例。

[站点速览](../examples/plugins/site-digest.zip) 是一个可直接上传的 ZIP 示例包。它在首页展示文章，在独立后台页显示授权状态，还能为文章、评论和友链事件返回处理说明。使用它无需安装编译工具或重启服务器。

## 在管理中心试用

1. 用超级管理员账号打开 [第三方插件](http://127.0.0.1:3000/admin/plugins/packages)，选择示例文件，点击「检查插件包」。核对来源、摘要、展示位置和权限。
2. 勾选「读取最新文章」和「展示自定义组件」再安装。打开首页，首屏下方会出现带标题的卡片和文章链接。未授权组件时，本示例降级为纯文本。
3. 回到插件列表，展开「管理权限」。勾选「读取站点信息」「添加后台页面」，保存后点击「插件页面」。撤销后台权限后再访问该页面会返回 404。
4. 勾选需要的事件类型并保存。成功提交评论或修改文章后，刷新插件列表，展开「事件记录」查看处理结果。保存权限会清空旧记录。

首次安装默认不授权。升级只预选仍在新版清单内的既有授权。新增权限需要手动勾选。确认安装、升级和保存权限时，以这次提交的完整勾选结果为准。重启、停用再启用会保留授权。卸载后重新安装需要重新授权。只有超级管理员可以管理授权，提交受原有会话、CSRF 和配置版本检查保护。

## 清单和权限

沿用 [ZIP 包格式](wasm-plugins.md#包格式)，在根目录的 `manifest.json` 中将 `api` 设为 2 并增加 `permissions`。该字段必须是数组，允许空数组，未知权限、重复权限和未声明的授权都会被拒绝。只做后台页或事件订阅时，使用 `"slot": "none"`。声明依赖不会获得依赖项的权限。

```json
{
  "id": "ext.site-digest",
  "name": "站点速览",
  "version": "1.0.0",
  "api": 2,
  "slot": "home.after-hero",
  "requires": [],
  "permissions": [
    "data.site", "data.posts", "ui.components", "admin.page",
    "events.posts", "events.comments", "events.links"
  ]
}
```

| 权限 | 授权范围 |
| --- | --- |
| `data.site` | 公开的站点名称和简介，分别最多 64 和 160 个字符 |
| `data.posts` | 最近 5 篇公开文章的标题和路径，标题最多 96 个字符，按发布时间、编号降序 |
| `ui.components` | 在自己的展示位置和获准的后台页组合宿主组件 |
| `admin.page` | 为超级管理员提供一个只读页面，地址为 `/admin/plugins/packages/{id}` |
| `events.posts` | 订阅文章变更，包括草稿和批量操作的变更通知，不含标题和正文 |
| `events.comments` | 订阅新评论，包括待审评论和后台回复，不含内容或作者资料 |
| `events.links` | 订阅新友链申请，不含申请人、网址或联系方式 |
| `routes.public` | 提供独立页面和只读 JSON 接口，配套声明 `routes` |
| `storage.private` | 读取本插件的 1 KiB 字符串映射，由获授权的定时任务更新 |
| `tasks.interval` | 执行定时任务，配套声明 `intervalSeconds` |
| `override.share` | 用宿主组件或文本替换文章分享区，配套声明 `article.share` 插槽 |

清单只声明权限，无法写入授权。检查阶段以模拟数据试运行声明的入口，允许试用清单内的能力，结果不会在站点显示或写入事件记录。运行时只提供实际授权。不得依赖试运行时某项能力可用。

## 输入

沿用 `memory` 和 `render(i32, i32) -> i64`。主进程按授权选择字段，工作进程把至多 4096 字节的 UTF-8 JSON 写入偏移 32768，传入指针和字节数。返回值的高 32 位是输出指针，低 32 位是字节数，输出最多 2048 字节。同一插件的前台、后台和事件请求在独立工作进程中串行执行。每次调用使用新的沙箱实例，不能通过线性内存在调用间保存状态。调用预算见[隔离边界和性能](wasm-plugins.md#隔离边界和性能)。

```json
{
  "kind": "page",
  "title": "示例站点",
  "path": "/",
  "permissions": ["data.site", "data.posts", "ui.components"],
  "data": {
    "site": {"name": "示例站点", "description": "读书笔记"},
    "posts": [{"title": "今天读什么", "path": "/posts/today"}]
  }
}
```

- `page` 的基本输入是公开标题和路径，首页标题就是站点名称。无附加授权时仍可获得基本输入。查询参数、请求头、Cookie、会话、正文和用户资料均不传入。
- `admin` 的标题为插件名称，路径为该插件的后台地址。后台使用同样的公开数据范围。该页面不接受插件自定义路径、表单提交或数据库操作。
- `permissions` 只含当前插件实际获准的权限。`data` 缺少未授权的字段。文章摘要只取已发布且到达发布时间的记录，正常无内容时返回空数组。数据库异常或超时会省略 `posts`。输入过长时从末尾整条舍弃文章，仍超限则跳过该输出。处理缺少字段的情况时应提供合理的默认文案或返回长度 0。
- `event` 只提供事件所需的数据，`data` 始终是空对象，`title` 和 `path` 均为空字符串。

## 输出

返回长度 0 可隐藏内容。纯文本使用 `{"text":"示例文字"}`。已获组件权限时可以返回 1 至 6 个组件，显示顺序与数组一致。

```json
{
  "components": [
    {"type":"card","title":"最近发布","text":"今天读什么"},
    {"type":"metric","label":"公开文章","value":"5"},
    {"type":"notice","tone":"info","text":"仅展示最新文章"},
    {"type":"link","label":"浏览文章","href":"/posts"}
  ]
}
```

卡片标题最多 80 个字符，组件正文最多 512 个字符，标签和指标值最多 48 个字符。所有内容字段均为非空字符串。提示类型可用 `info`、`success`、`warning`。链接限站内公开路径，包括 `/`、`/posts`、`/about`、`/projects`、`/videos`、`/links`、`/gallery`，以及 `/posts/`、`/tags/`、`/categories/`、`/gallery/` 后接 1 至 191 个小写英文字母、数字或短横线。链接不接受参数、片段或外部地址。

宿主校验结构、转义内容并使用主题样式生成 HTML。禁止自带 HTML、脚本、CSS、事件属性和任意链接。未获组件权限却返回组件、出现未知字段或违反长度限制时，输出校验会失败。试运行失败会阻止安装或升级。正式运行时首次失败将触发[故障隔离](wasm-plugins.md#故障隔离与恢复)，同时暂停依赖该插件的扩展。请为每项可选权限设计未授权时的输出，必要时返回长度 0。

## 事件

订阅权限直接对应主题，无需另行注册。示例输入如下。

```json
{
  "kind": "event", "title": "", "path": "",
  "permissions": ["events.comments"], "data": {},
  "event": {"topic": "comments.created", "id": 42, "postId": 7, "approved": false}
}
```

| 主题 | 额外字段 |
| --- | --- |
| `posts.changed` | 如果有单条文章编号则包含 `id`。批量操作省略该字段 |
| `comments.created` | 评论编号 `id`、文章编号 `postId`、审核状态 `approved` |
| `links.submitted` | 无 |

返回长度 0 表示成功且无备注，也可以返回 `{"text":"已收到新评论"}`。解码后的备注最多 512 字节。事件处理不支持组件输出或写入业务数据。事件回调执行失败或返回无效备注时，插件会被隔离，已提交的业务数据不受影响。

事件任务与业务数据在 PostgreSQL 同事务提交，主进程随后异步投递。进程退出后会继续处理未确认任务。失败重试可能再次调用同一事件的沙箱，成功确认的每个任务只追加一条回执。每个插件保留最近 10 条处理记录，时间为北京时间。升级、保存权限、单独重启插件、停用或卸载会清空旧授权版本的记录和任务。详见[重试与恢复](reliability.md)。

## 构建示例

[示例源码](../examples/plugins/site-digest.c) 和 [清单](../examples/plugins/site-digest.manifest.json) 可用于制作自己的版本。示例仅提取宿主紧凑 JSON 中的已知字段，通用插件请使用适合 wasm32 的 JSON 解析器。以下命令使用 Zig 0.14.1 的 C 编译器和 Node.js 打包工具，输出文件需要使用新文件名。

```sh
zig cc -target wasm32-freestanding -Oz -nostdlib '-Wl,--no-entry,--export=render,--global-base=36864,-z,stack-size=8192,--strip-all' examples/plugins/site-digest.c -o site-digest.wasm
node examples/plugins/pack.mjs examples/plugins/site-digest.manifest.json site-digest.wasm demo.zip
```

隔离边界、发布包、同步和回退步骤见 [插件运维说明](wasm-plugins.md)。本实例提交后对新请求生效，已开始的请求沿用原快照，其他实例通常在约 5 秒内同步。
