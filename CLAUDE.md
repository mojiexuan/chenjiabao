# 码界轩

Nuxt 4 个人博客。

## 设计规范

前台的所有视觉改动都必须遵循 [docs/design-system.md](docs/design-system.md)，内容包括色彩令牌、字体、栅格、组件模式、动效和自检清单。
新增页面或组件前先读这份文档，提交前按文末清单自检。

## 架构规范

目录结构、模块分层、依赖方向和文件拆分规则见 [docs/architecture.md](docs/architecture.md)。
新增业务域先建 `server/modules/<domain>`、`app/api/<domain>.ts`、`shared/types/<domain>.ts`，再写页面。

## 校验命令

- `pnpm lint`
- `pnpm check:components`
- `pnpm check:structure`
- `pnpm typecheck`
- `pnpm build`
