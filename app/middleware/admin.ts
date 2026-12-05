/**
 * 后台页面守卫：必须登录且是超管。
 *
 * 接口侧的入口中间件（server/middleware/02.guard.ts）按路径前缀独立拦截，
 * 绕过前端直接打接口一样被拒。这里只负责不让人看到无用的空壳页面。
 */
export default defineNuxtRouteMiddleware(async (to) => {
  const { loggedIn, isAdmin, ready, refresh } = useAuth()

  if (!ready.value) await refresh()

  if (!loggedIn.value) {
    return navigateTo({ path: '/login', query: { from: to.fullPath } })
  }

  if (!isAdmin.value) {
    // 已登录但权限不够，明确告知而不是弹回登录页
    return abortNavigation(
      createError({ statusCode: 403, statusMessage: '这个页面需要超级管理员权限' }),
    )
  }
})
