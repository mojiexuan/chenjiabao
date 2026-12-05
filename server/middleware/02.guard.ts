/**
 * 统一入口鉴权。按路径前缀集中拦截，新增接口只要放对目录就自动受保护，
 * 不依赖开发者记得在 handler 里写 requireAdmin。
 *
 * handler 内的 requireUser/requireAdmin 保留为第二道防线：
 * 目录约定之外的接口（如 /api/comments 里的作者身份判断）仍需就近校验。
 */

/** 需要超管的路径前缀 */
const ADMIN_PREFIXES = ['/api/admin/']

/** 需要登录的路径前缀 */
const USER_PREFIXES = ['/api/me/', '/api/auth/session', '/api/auth/logout']

export default defineEventHandler((event) => {
  const path = event.path.split('?')[0] ?? ''
  if (!path.startsWith('/api/')) return

  const user = getOptionalUser(event)

  if (ADMIN_PREFIXES.some((p) => path.startsWith(p))) {
    if (!user) throw createError({ statusCode: 401, statusMessage: '未登录或会话已过期' })
    if (user.role !== 'super_admin') {
      throw createError({ statusCode: 403, statusMessage: '需要超级管理员权限' })
    }
    return
  }

  // session 查询本身允许匿名（返回 null），logout 也不该因未登录而报错
  if (path === '/api/auth/session' || path === '/api/auth/logout') return

  if (USER_PREFIXES.some((p) => path.startsWith(p)) && !user) {
    throw createError({ statusCode: 401, statusMessage: '未登录或会话已过期' })
  }
})
