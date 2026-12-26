# 主题开发指南

## 切换与回退

超级管理员进入 `/admin/themes`，或在站点命令面板搜索“主题”。点击“启用”会提交受会话和 CSRF 保护的表单，无需 JavaScript。刷新前台可看到新主题。主题在全站生效，访客的浅色或深色偏好独立保留。要恢复原有界面，重新启用“宣纸”。

后台、管理错误页和 API 不套用访客主题。站点首页、文章、业务页面、登录与个人中心使用选中主题的样式。登录使用独立表单布局。普通文章数据、Markdown、路由和权限由应用及插件负责。

```sh
./chenjiabao --list-themes
```

Windows 使用 `.\chenjiabao.exe --list-themes`。该命令无需数据库连接，只列出编译进程序的内置主题。已安装的 ZIP 主题见后台的「主题包」。页面实际使用的主题按以下顺序选择。

1. 现有 `site_settings` 表中 `siteTheme` 指向的内置主题或校验通过的已安装主题包。
2. 环境变量 `CMS_THEME` 指定的主题。未设置或留空时使用 `paper`。显式配置的 ID 无效时启动报错。
3. 站点配置无法读取时，错误页使用默认主题。

保存后本进程的后续请求读取新设置，不重启应用。已在处理的请求继续使用原来的配置。多实例需部署相同主题集合，并使用一致的默认配置，其他实例的设置缓存最多保留约 5 秒。切回旧版本无需变更表结构。

## 在线安装 ZIP 主题包

1. 下载仓库中的[靛青示例包](../examples/themes/indigo.zip)。超级管理员打开 `/admin/themes`，点击「主题包」，选择 ZIP，点击「安装」。安装不会改变当前页面样式。
2. 在 `/admin/themes/packages` 检查配色预览、基础布局、版本和标识。点击「启用」，打开前台并切换明暗模式检查效果。全程支持原生表单，服务无需重启。
3. 卸载前先启用其他主题，再返回主题包列表勾选「确认卸载」并提交。安装同一标识的新版时也按此顺序操作。想保留旧版以便随时切回，可为新版使用另一标识。

复制[示例清单](../examples/themes/theme.json)，编辑后打包为 ZIP。根目录只放一个 UTF-8 的 `theme.json`，不包含外层文件夹、额外文件或软链接。支持 ZIP32 存储和 Deflate，ZIP 上限为 96 KiB，清单解压后上限为 8 KiB。使用 Node 24 运行 `node examples/themes/build.mjs` 可从示例清单重新生成 `indigo.zip`。

```json
{
  "id": "custom.indigo",
  "version": "1.0.0",
  "name": "靛青",
  "description": "沿用宣纸的版式，配以靛色链接和淡蓝底色。",
  "base": "paper",
  "light": { "background": "#f5f7ff", "foreground": "#171c32", "accent": "#384288" },
  "dark": { "background": "#111528", "foreground": "#f1f3ff", "accent": "#b7c2ff" }
}
```

- 上述字段均为必填项，不接受额外字段。`id` 以 `custom.` 开头，后缀以小写英文字母开头，限小写英文字母、数字和短横线，总长不超过 40 位。每站最多安装 16 个主题包。
- `version` 使用语义化版本，最长 32 位。`name` 和 `description` 分别限制为 32 和 120 个字符，去掉首尾空白，不含尖括号或控制字符。
- `base` 选择 `paper` 或 `jade`，沿用该主题编译好的布局、组件及插件样式。两套配色均使用 `#RRGGBB`。浅色背景相对亮度至少 0.8，深色背景至多 0.035。每套配色的正文、强调色与背景对比度均须达到 4.5:1。
- 服务只把核验过的颜色写进固定的 CSS 变量，拒绝上传脚本、任意样式和 HTML 模板。前台 HTML 的 `data-theme-package` 和 `data-theme-fingerprint` 分别记录标识和规范化清单的 SHA-256 摘要。摘要用于识别内容变化，不能证明来源。

安装时只在 PostgreSQL 的 `site_settings` 表保存规范化的清单，键名为 `themePack.<id>`，不用写入部署目录。选择、安装和卸载共用跨实例事务锁。旧表单在同名包更换内容后失效。读取时重新核验清单，缺失或损坏时回退到内置主题。先启用一个内置主题，即可卸载损坏的包并重新安装。降级到不支持主题包的版本前应先切回内置主题。

## 构建内置主题

以 `themes/jade/` 为完整示例。新增目录 `themes/mist/`，目录名是主题 ID，以小写英文字母开头，只包含小写英文字母、数字、短横线，最长 40 个字符。至少添加一个 `theme.json`。

```json
{
  "name": "薄雾",
  "description": "保留默认布局，以青蓝色标记链接。",
  "preview": ["#f7f5ef", "#141413", "#155e75"]
}
```

`preview` 是管理页预览用的浅色背景、正文和强调色，均使用六位十六进制。可在同目录创建 `style.css`。

```css
:root[data-site-theme="mist"] {
  --accent: #155e75;
  --accent-hover: #164e63;
  --on-accent: #ffffff;
}
:root[data-site-theme="mist"].dark {
  --accent: #67e8f9;
  --accent-hover: #a5f3fc;
  --on-accent: #083344;
}
```

在根目录执行 `cargo build --locked --release`。首次构建先运行 `npm --prefix ui ci`。新程序会自动收录该主题，无需改 Rust 或运行时分发主题目录。切换到新主题后，页面只引用该主题的一份附加样式表。默认“宣纸”没有额外的主题请求。

## 替换布局与组件

可从 `themes/paper/` 复制要改的单个文件到新主题同名路径。省略的文件沿用“宣纸”。例如只替换首屏和页脚时，导航与文章仍然复用原有模板。布局与组件可独立组合。

| 路径 | 作用 | 可用插槽 |
| --- | --- | --- |
| `layouts/site.html` | 公共页面框架 | `header`、`body`、`footer`、`palette` |
| `layouts/article.html` | 文章页框架、正文与侧栏 | `back`、`title`、`hero`、`before_content`、`prose`、`after_content`、`share`、`author`、`adjacent`、`comments`、`toc`、`after_article`、`drawer`、`top` |
| `components/header.html` | 导航与账号区 | `name`、`desktop`、`mobile`、`search`、`sun`、`moon`、`account`、`menu`、`close` |
| `components/hero.html` | 首页首屏 | `enso`、`motto`、`tagline`、`intro`、`signature`、`primary`、`secondary`、`arrow` |
| `components/footer.html` | 页脚 | `tagline`、`mail`、`nav`、`glyphs`、`seal`、`year`、`name`、`legal` |

插槽写作 `{{body}}`，花括号内不加空格。每个模板必须保留表内全部插槽，只有 `title` 和 `name` 可以重复。文章布局的 `hero` 接收文章题头，与首页首屏组件相互独立。保留键盘跳转、菜单、目录和阅读进度相关的 ID 与 `data-*` 属性。默认模板展示了各字段可用的上下文，正文和表单等 HTML 片段只能放在元素内容中，按钮类名放在 `class` 属性中。

构建器把模板编译为 Rust 函数，按实际片段长度一次预留输出空间。相同模板共用生成函数，请求期间不读取文件、不解析表达式。只编入可信来源且经过审查的模板和样式。构建检查可以拦截缺少插槽、未知插槽、重复插槽与内嵌脚本，不能替代安全审查。

## 覆盖插件样式

自定义主题按 `plugins/<插件 ID>.css` 组织样式。构建时先读取主题的 `style.css`，再按文件名排序合并插件样式，压缩后随程序发布。规则以对应的 `data-plugin` 属性限定作用域。下面的文件放在 `themes/mist/plugins/comments.css`。

```css
[data-plugin="comments"] #comment-form {
  background: var(--bg-2);
  border-radius: var(--radius-panel);
  padding: 1.5rem;
}
```

目前有 `comments`、`gallery`、`links`、`toolbox`、`article.copy-code`、`article.related` 六个入口。停用插件会移除相应内容和根元素。主题仍然只加载一份附加 CSS，样式不会重新启用插件。遇到空数据时，部分组件本身就不会输出。

## 发布前验证

- `node tests/theme-build.mjs` 检查模板继承、布局替换、样式合并和错误输入。
- `cargo test --locked` 检查选择、转义边界与缓存行为。
- 按 [README](../README.md) 准备临时 PostgreSQL 并运行接口和浏览器测试。核对普通访客、登录用户和超级管理员的权限，至少比较桌面与手机的明暗模式、禁用插件、禁用 JavaScript 和切回默认主题。
- `tests/theme-packs.mjs` 覆盖 ZIP 校验、跨实例切换、损坏回退、同名重装、无脚本表单、明暗配色和窄屏布局。
