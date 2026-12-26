# 码界轩

> 代码笔墨，心若星河，创意通灵

Claude 官网风格的个人站点：文章、视频、图片墙、友链，配一套完整管理后台。

## 技术栈

| 层 | 选型 |
|---|---|
| 框架 | Nuxt 4（SSR，数据层缓存） |
| 数据库 | PostgreSQL 17 + Drizzle ORM |
| 样式 | Tailwind CSS 4（CSS 变量设计令牌） |
| 动效 | GSAP 3（ScrollTrigger / SplitText / Flip） |
| 鉴权 | JWT（HS256，30 天，HttpOnly Cookie），`sessions` 表只存 jti 哈希用于设备列表和吊销 |
| 校验 | zod schema 放 `shared/schemas`，前端表单与后端接口共用同一份 |
| 编辑器 | CodeMirror 6 + 工具栏/快捷键 + Shiki 服务端预览 |
| 存储 | 阿里云 OSS（`ali-oss` V4 签名），服务端转发上传 |
| 限流 | Redis（可选，未配置则退回单机内存） |
| 分享图 | satori + resvg-wasm 服务端生成，内置中文字体 |
| 图标 | Iconify（Lucide，构建时打包） |

## 本地开发

使用 Node.js 22.13+ 和项目指定的 pnpm 11。数据库和 Redis 由 Compose 启动，应用在宿主机上运行，支持热更新。

```bash
pnpm install
cp .env.example .env             # 填 DB_PASSWORD、NUXT_SESSION_PASSWORD、ADMIN_EMAIL，OSS/SMTP 可先留空
docker compose up -d postgres redis
pnpm db:migrate                  # 建表
pnpm dev                         # http://localhost:3000
```

开发环境没配 SMTP 时，验证码会打在跑 `pnpm dev` 的终端里，不用装邮件服务也能登录：

```
  [auth] your@email.com 的登录验证码：217748
```

生产环境必须设置 `ADMIN_EMAIL`，否则应用会拒绝启动；它决定谁能成为超级管理员。配置后只有这个邮箱能获得超管；不配置时仅开发环境沿用“第一个登录邮箱”的兼容规则。

端口固定：Postgres `15432`、Redis `16379`，应用跑 `3000`。数据库和 Redis 只绑 `127.0.0.1`。

`NUXT_SESSION_PASSWORD` 至少 32 位，用 `openssl rand -base64 32` 生成。它同时作为验证码哈希的 pepper，改了会让所有在途验证码失效。

## 登录方式

邮箱验证码，免密码：

1. 打开 `/login`，填邮箱 → 收到 6 位验证码
2. 输入验证码 → 没注册过就自动建号
3. 配了 `ADMIN_EMAIL` 时只有该邮箱获得超管；开发环境未配置时第一个登录的邮箱获得超管

超管能进 `/admin` 管理全站；普通用户能在 `/me` 改昵称头像简介、看自己的评论记录（含待审核的），评论时不用重复填昵称邮箱。

开发环境下验证码会打到服务端控制台，没配 SMTP 也能调。生产环境必须配好 SMTP，否则发不出码。

安全边界：验证码只存 HMAC-SHA256（用会话密钥当 pepper）、10 分钟过期、最多试 5 次、用完即废、同邮箱 60 秒才能重发、同 IP 十分钟最多 8 次。「全站只能有一个超管」在数据库层用部分唯一索引兜底，并发注册也不会产生第二个。

### 会话与鉴权

登录成功后签发 JWT（HS256，30 天）：

- 浏览器侧**只走 HttpOnly Cookie**：SSR、页面请求和接口调用都由浏览器自动带票，
  JS 读不到 token，前端不往 localStorage 里放任何东西。
- 登录接口响应体里还会返回一份 token，那是给脚本/冒烟测试用
  `Authorization: Bearer` 调接口的，前端不保存。
- `sessions` 表只存 jti 的 SHA-256，用于登录设备列表和吊销名单；退出登录、个人中心下线、删号会吊销对应 jti 并立刻生效。换掉 `NUXT_SESSION_PASSWORD` 会让所有已签发的 token 立刻失效。

鉴权在**请求入口统一拦截**，不依赖各个 handler 自己记得校验：

- `server/middleware/01.auth.ts` 解析 JWT，把用户挂到 `event.context.user`
- `server/middleware/02.guard.ts` 按路径前缀拦截 —— `/api/admin/**` 必须超管，`/api/me/**` 必须登录
- handler 里的 `requireAdmin()` / `requireUser()` 作为第二道防线保留

角色每次从 `users` 表读，不缓存在 JWT 里，所以后台改了权限立刻生效。
前端所有入参在服务端**独立重新校验一遍**（`shared/schemas` 那份 zod），
登录用户的昵称邮箱一律取会话值，不接受前端传入。

## 回归测试

- `pnpm test` 检查 Markdown 目录与正文锚点、服务端依赖边界，无需构建或数据库。
- 先执行 `pnpm build`，再执行 `pnpm test:production`。测试从临时目录启动构建产物，验证只配置 `.env` 时的启动行为和数据库断开时各页面的 HTTP 状态。
- 如需验证正常读写，将 `TEST_PG_BIN` 设为本机 PostgreSQL 17 的 `bin` 目录，再执行 `pnpm test:production`。需要 `initdb`、`pg_ctl` 和 `pg_trgm` 扩展。测试会创建临时实例、执行迁移，检查空站、真实 404、后台列表、文章发布及撤回，结束后删除临时实例。未设置时会明确跳过这组测试。

上述测试不使用项目的 `.env` 或已有数据库。原有的 `BASE=http://localhost:3000 bash scripts/smoke-auth.sh` 则检查正在运行的服务。设置 `SMOKE_EMAIL` 会通过脚本向配置的数据库写入测试验证码，请仅在测试环境使用。

## 部署

只把数据库和 Redis 交给 Docker，应用在宿主机上跑：

```bash
cp .env.example .env      # 填写 DB_PASSWORD、NUXT_SESSION_PASSWORD、ADMIN_EMAIL、OSS、SMTP
docker compose up -d postgres redis
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm build
pnpm start
```

在项目根目录执行 `pnpm start`，等价于 `node --env-file-if-exists=.env .output/server/index.mjs`。它会在加载服务端代码前读取当前工作目录的 `.env`，已注入的环境变量优先。使用 systemd 或 pm2 时也要设置工作目录。若进程管理器已提供全部配置，可以省略 `.env`。应用默认监听 `3000`，可通过 `PORT` 修改。

生产环境必须配置 `ADMIN_EMAIL`，只有这个邮箱能获得超管权限。启动后用该邮箱访问 `/login` 完成第一次登录。**生产环境必须配好 SMTP**，否则验证码发不出去，登录接口会返回 503。

上线前确认 `NUXT_PUBLIC_SITE_URL` 或后台「站点设置 → 站点地址」填的是正式域名。它决定 canonical、sitemap、RSS、OG 图和 JSON-LD 里的绝对地址；留成 localhost 会让搜索引擎和 AI 抓取器拿到本地地址。

compose 编排叫 `chenjiabao_blog`，两个容器 `chenjiabao_blog_postgres` / `_redis`，网络 `chenjiabao_blog_network`。镜像前缀写在 compose 文件里，换源直接改 `image`。

数据用**本地目录绑定挂载**而不是 Docker 命名卷，方便打包移植：

```
volumes/chenjiabao_blog/postgres/data      数据库数据
volumes/chenjiabao_blog/postgres/db_back   备份用（容器内挂在 /db_back）
volumes/chenjiabao_blog/redis/data         Redis（只有限流计数，丢了无所谓）
```

迁移机器直接把 `volumes/` 整个目录拷过去即可。这个目录已在 `.gitignore` 里。

数据库和 Redis 只绑 `127.0.0.1`，不暴露公网。前面挂 Nginx 反代到 `127.0.0.1:3000` 并配 HTTPS：

```nginx
client_max_body_size 50m;

proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
```

备份数据库：

```bash
docker compose exec postgres pg_dump -U chenjiabao_blog chenjiabao_blog > volumes/chenjiabao_blog/postgres/db_back/backup.sql
```

## 站点设置

`/admin/settings` 管站点名称、描述、地址、关键词、作者信息、首页格言与引言、关于页导语与自述正文、默认分享图、页脚文字、ICP 和公安备案号、通知邮箱、统计代码，以及三个开关：评论总开关、评论是否需审核、友链申请开关。

首页格言显示在主视觉右上角，首页引言显示在大标题下方；两者留空都不显示。

关于页导语留空时沿用作者简介；自述正文用空行分段，留空则自述区不显示正文。

开关是服务端强制的，不只是前台藏 UI —— 关掉评论后直接调 `/api/comments` 也会被拒。

保存后会清掉设置缓存和分享图缓存，前台立即生效。多实例部署时其他实例最多 30 秒后同步（进程内缓存的 TTL）。

统计代码会原样插入每个前台页面并在访客浏览器里执行，只有超管能写，后台页面不注入。只粘贴信得过的来源。

关于页的「一些节点」在 `/admin/timeline` 配置：每条设置年、月、日、时、分、秒，以及标题和描述，按发生时间倒序展示。没有节点时整段隐藏，不预置任何内容。

关于页的「在用的工具」在 `/admin/toolbox` 配置：先建分类，再给分类添加工具，两者都可以排序。没有工具的分类不会出现在前台；没有分类或工具时整段隐藏。

## SEO / GEO

- `/sitemap.xml`、`/robots.txt`、`/rss.xml`、`/feed.json` 由服务端动态生成。
- `/llms.txt` 给 AI 检索/回答引擎提供站点简介、核心页面、最近文章和订阅入口。
- 前台页面统一输出 canonical、OG、Twitter Card；文章页额外输出 `BlogPosting`、`BreadcrumbList`，关于页输出 `Person`，项目/视频/相册输出对应的 `ItemList` / `ImageGallery`。
- 文章阅读页末尾的「导出」提供两个按钮：`Markdown` 复制带元信息的 Markdown 全文，`LLM` 复制适合直接投喂给大模型的上下文文本（标题、作者、时间、摘要、正文、原文链接）。
- 空分类/空标签页会输出 `noindex`，搜索页和登录/个人中心则始终不收录。

## 分享图（OG image）

文章的 `og:image` 按这个优先级取：文章自设 OG 图 → 封面图 → `/og/posts/<slug>.png` 实时生成 → 后台配的默认图。

生成用 satori 排版 + resvg-wasm 光栅化，都是纯 JS/wasm，不需要无头浏览器（省 300MB 镜像）也不需要 sharp。中文字体（思源黑体简中子集，约 1.5MB×2）放在 `server/assets/fonts/`，构建时内联进产物 —— satori 必须拿到字体二进制，而国内服务器取不到 Google Fonts。注意 satori 不支持 woff2，只能用 woff/ttf/otf。

标题从数据库取而不是查询串，所以这不是个任意文字渲染接口；草稿和不存在的文章都返回 404。渲染一次约 250-400ms，结果按 base64 缓存，命中后约 6ms。

## 命令面板

⌘K（Mac）或 Ctrl+K 唤起，也可以按 `/`（不在输入框里时）或点页头的搜索按钮。搜文章、视频、相册，或跳转页面、切换深浅色、进后台。方向键选择、回车打开、Esc 关闭。

## 限流

配了 `REDIS_HOST` / `REDIS_PORT` 就用 Redis 计数，多实例共享同一份阈值；没配则退回单机内存。

Redis 不可用时自动降级到内存计数并熔断 10 秒。

## 对象存储

阿里云 OSS，用官方 `ali-oss` SDK，V4 签名，`cname: true` 走自定义域名。所有文件落在 `chenjiabao/blog/年月日/` 前缀下。

上传走「浏览器 → 服务端 → OSS」而不是预签名直传：AccessKey 完全不出服务端，也不用配存储桶跨域。代价是文件多一跳带宽，个人站规模无所谓。

反代要放开 body 上限，否则大图会被 Nginx 挡在门外：

```nginx
client_max_body_size 50m;
```

建议给 OSS 单独建 RAM 用户，权限只给 `oss:PutObject` / `oss:GetObject` / `oss:DeleteObject`，资源限定到 `acs:oss:*:*:你的桶名/chenjiabao/blog/*`。删除操作在代码里也做了前缀校验，不会误删这个前缀之外的对象。

## 常用命令

```bash
pnpm dev             # 开发
pnpm build           # 构建
pnpm start           # 启动生产构建，按需读取 .env
pnpm test            # 单元测试
pnpm test:production # 对刚构建的 .output 执行集成测试
pnpm lint            # 代码规范检查
pnpm check:structure # 模块边界、文件行数、接口路径检查
pnpm typecheck       # 类型检查
pnpm db:generate     # 改了 schema 后生成迁移
pnpm db:studio       # 可视化查库
```

## 目录结构

```
app/
  api/          前端唯一的数据访问层，一个业务域一个文件
  components/   展示组件（按业务域分目录）
  pages/        文件路由，只做页面编排
  composables/  跨组件状态与副作用
server/
  modules/      业务模块：repository / service / vo，按域拆分
  api/          薄 adapter，鉴权后转给模块
  assets/       字体等随构建内联的资源
  db/schema/    一张表一个文件
  routes/       rss.xml、sitemap.xml、robots.txt、feed.json、og/ 分享图
  utils/        跨域基础设施：env、redis、mail、oss、限流、auth/session、settings
shared/
  constants/    常量与默认值
  enums/        封闭集合
  types/        实体/输出契约
  schemas/      zod 输入校验
  utils/        纯函数
```

更细的依赖方向、模块分层与文件上限见 [docs/architecture.md](docs/architecture.md)。

## 设计令牌

色板和字体收在 `app/assets/css/tokens.css` 的 `@theme` 里（`main.css` 只负责按顺序 import 各层），改一处全站生效。暗色模式在 `.dark` 下覆盖同名变量，首屏由 `nuxt.config.ts` 里的内联脚本同步应用，不会闪白屏。

所有动画都过 `prefers-reduced-motion` 检测，关了动效偏好只保留透明度渐变。
