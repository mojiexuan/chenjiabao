import type { H3Event } from 'h3'

import type { SessionUser } from '#shared/types/user'

// SessionUser 的定义在 shared/types/user，这里不再导出，避免自动导入出现同名冲突

/**
 * 取当前用户。
 *
 * 会话由 `server/middleware/01.auth.ts` 在请求入口统一解析并挂到
 * `event.context.user`，这里只读结果，不重复查库。
 */
export function getOptionalUser(event: H3Event): SessionUser | null {
  return event.context.user ?? null
}

/** 任意已登录用户 */
export function requireUser(event: H3Event): SessionUser {
  const user = getOptionalUser(event)
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: '未登录或会话已过期' })
  }
  return user
}

/**
 * 必须是超管。
 *
 * 入口中间件已按路径前缀拦过一道，这里是就近的第二道 ——
 * 新增接口如果放在 /api/admin 之外，也不会漏掉鉴权。
 */
export function requireAdmin(event: H3Event): SessionUser {
  const user = requireUser(event)
  if (user.role !== 'super_admin') {
    throw createError({ statusCode: 403, statusMessage: '需要超级管理员权限' })
  }
  return user
}

/** 只能操作自己的资源：越权一律 403，不泄露资源是否存在 */
export function requireOwnership(event: H3Event, ownerId: number | null): SessionUser {
  const user = requireUser(event)
  if (user.role !== 'super_admin' && ownerId !== user.id) {
    throw createError({ statusCode: 403, statusMessage: '无权操作他人的数据' })
  }
  return user
}
