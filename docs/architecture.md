# 码界轩架构规范

这份文档定义代码的物理结构与依赖方向。**新增代码按此执行；重构完成后，现有代码也必须符合。**
规范不是建议，`pnpm check:structure` 会在本地和 CI 中执行。

## 1. 目标

代码首先是给人读的，其次才是给机器跑的。

- 打开一个目录，就知道它负责哪个业务域；
- 打开一个文件，就知道它属于哪一层、改它会影响谁；
- 业务规则只有一处，不在页面、handler、SQL 之间来回抄；
- 依赖方向固定，不出现「前端 import 服务端实现」这种隐性耦合。

## 2. 依赖方向

```
app/  ──────► shared/
server/ ─────► shared/
shared/ ─────► （不依赖 app/server）
```

- `app` **禁止** import `~~/server/**`（类型也不行）。
- `server` 只依赖 `shared` 与自身模块。
- `shared` 只能依赖 `shared` 和第三方库，不能反向依赖任何一端。
- 跨端类型只放 `shared/types`，跨端校验只放 `shared/schemas`。

## 3. 目录

```
shared/
  constants/<domain>.ts     # 常量、默认值、展示映射
  enums/<domain>.ts         # 封闭集合（as const + 同名类型）
  types/<domain>.ts         # 实体/输出契约/跨端共享类型
  schemas/<domain>.ts       # zod 输入校验
  utils/<topic>.ts          # 纯函数，无状态、无 IO
  contracts/<domain>.ts     # 跨端 API 响应契约（按需）

server/
  modules/<domain>/
    <domain>.controller.ts  # event → 校验/鉴权 → service → VO
    <domain>.service.ts     # 业务规则、事务、缓存失效
    <domain>.repository.ts  # 只写 SQL / Drizzle
    <domain>.vo.ts          # 该域输出结构
    <domain>.types.ts       # 仅该域使用的类型
    <domain>.constants.ts   # 仅该域使用的常量
  api/**                    # 薄 adapter，默认 export controller
  db/schema/<table>.ts      # 一张表一个文件，index.ts 汇总
  db/filters/               # 多个仓储共同使用的无 IO 查询条件
  utils/                    # 跨域基础设施：env/redis/mail/oss/rate-limit/auth/session/settings
  plugins/ middleware/ routes/

app/
  api/                      # 前端唯一的数据访问层
    client.ts               # fetch 封装、错误归一
    <domain>.ts             # 该域的端点函数 + 返回类型
    admin/<domain>.ts       # 后台端点
  components/<domain>/      # 展示组件
  pages/                    # 只编排，不写接口路径
  composables/              # 跨组件状态与副作用
```

## 4. 文件规则

- **手写代码单文件上限 300 行**。迁移、生成代码、纯内容数据进白名单。
- 超限先按职责拆，不允许为了行数把无关代码硬塞到一起。
- 一个文件只承担一个主题；类型、常量、枚举**按主题拆**，不是按单个符号拆。
  - 反例：`types.ts` 里塞 40 个不相关接口；`constants.ts` 成为全局杂货铺。
  - 正例：`types/posts.ts`、`types/comments.ts`、`constants/site.ts`。
- 禁止 `utils.ts` / `helpers.ts` / `common.ts` 这类无边界文件名；`shared/schemas/common.ts` 只放校验原语。
- 一个文件只允许一个主要导出概念；文件夹用 `index.ts` 做汇总，但业务代码不搞多层 barrel。

## 5. 服务端模块

每个业务域一个 `server/modules/<domain>/`。一次请求的流向固定：

```
server/api/**（adapter）
  → controller（解析 event、鉴权、调 service）
    → service（业务规则/事务/缓存）
      → repository（SQL）
        → db
```

- `server/api/**` 只做 `export default <controller>`，不写业务。
- controller 可以被多个路由复用；event 解析只在这一层。
- service 不 import `H3Event`，只接收普通入参；方便测试和复用。
- repository 不抛 `createError`，只返回数据/`null`，由 controller 决定 HTTP 语义。
- 读接口同样走 service；不要把 SQL 写回 handler。
- 模块之间通过 service 组合，不跨模块直连 repository。
- 多个仓储需要相同的 SQL 条件时复用 `server/db/filters` 中的纯函数。例如公开文章列表、搜索和统计共用 `livePostFilter()`。

## 6. 前端数据访问

- 所有接口调用集中在 `app/api/**`：
  - 读：暴露 URL builder（给 `useFetch` 保留 SSR）或返回 Promise 的函数；
  - 写：`api.post/put/patch/del`，统一错误处理。
- 页面/组件不出现 `'/api/...'` 字符串，不手写响应类型。
- 响应类型来自 `shared/types`；请求参数类型来自 `shared/schemas` 的 `z.infer`。
- cookie 认证由浏览器自动携带，前端不读写 token。
- 页面主请求使用 `usePageData` 处理 `await useFetch(...)` 的结果，保留接口的错误状态码。有效的空列表按正常页面渲染，次要内容可独立降级。

## 7. 命名

- 文件：`<domain>.<role>.ts`（`posts.service.ts`、`posts.repository.ts`）。
- 目录：业务域名用复数（`posts`、`comments`），平台能力用单数（`auth`、`settings`）。
- 类型：`PostListItem`、`PostDetail`、`AdminPostRow`；避免 `Data`、`Info`、`Item` 这类泛名。
- 常量：`POST_STATUSES`、`DEFAULT_PAGE_SIZE`；枚举值用 `as const` + 同名 union type。
- 函数：读 `getX` / `listX`，写 `createX` / `updateX` / `deleteX`；布尔 `isX` / `hasX`。

## 8. 校验

提交前必须通过：

```bash
pnpm lint
pnpm check:components
pnpm check:structure
pnpm test
pnpm typecheck
pnpm build
pnpm test:production
```

`check:structure` 至少检查：

- `app/**` 不出现 `~~/server`；
- 页面/组件不出现 `'/api/`；
- 业务文件不超过 300 行；
- `server/modules/**` 不得缺失 controller/service（简单模块可只有 service）；
- `server/api/**` 与 `server/routes/**` 不可直接引用仓储、数据库或 ORM；
- 仓储仅可在同一业务域内部引用，controller 只能经由 service 访问仓储；
- `server/utils` 不得新增业务域文件。

## 9. 变更流程

- 新业务域：先建 `server/modules/<domain>` + `app/api/<domain>.ts` + `shared/types/<domain>.ts`，再写页面。
- 修改规范：先改本文档并说明理由，再改代码；不允许「代码先长歪，文档后补」。
- 每一次重构都必须保持接口路径、响应结构、数据库 schema、页面行为不变。
