# 镜像前缀，默认走毫秒镜像加速；想用官方源就传 --build-arg REGISTRY=
ARG REGISTRY=docker.1ms.run/

# ---------- 构建阶段 ----------
FROM ${REGISTRY}node:22-alpine AS builder

RUN corepack enable
WORKDIR /app

# CI=true 让 pnpm 不弹交互确认（容器里没有 TTY）。
# verify_deps_before_run=false 关掉「跑脚本前先校验依赖」——
# 上面装依赖时用了 --ignore-scripts，postinstall 没执行，
# pnpm 会判定 node_modules 不一致而尝试重装并清目录，然后因无 TTY 失败。
ENV CI=true
ENV npm_config_verify_deps_before_run=false

# 先只拷依赖清单，让 pnpm 层能命中缓存
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY . .
# 构建期不连库，但 nuxt prepare 需要这些变量存在
ENV NUXT_DATABASE_URL="postgresql://build:build@localhost:5432/build"
ENV NUXT_SESSION_PASSWORD="build-time-placeholder-at-least-32-chars"
RUN pnpm build

# ---------- 运行阶段 ----------
FROM ${REGISTRY}node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV CI=true
ENV npm_config_verify_deps_before_run=false

# 迁移脚本要用到 drizzle-kit，单独装
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY drizzle.config.ts ./
COPY --from=builder /app/server/db ./server/db
RUN pnpm install --frozen-lockfile --prod=false --ignore-scripts \
  && pnpm store prune

COPY --from=builder /app/.output ./.output

# 非 root 运行
RUN addgroup -g 1001 nodejs && adduser -u 1001 -G nodejs -s /bin/sh -D nuxt \
  && chown -R nuxt:nodejs /app
USER nuxt

EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
