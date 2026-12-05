/**
 * 需要登录的页面守卫。接口侧有入口中间件 + requireUser 双重校验，这里只挡 UI。
 */
export default defineNuxtRouteMiddleware(async (to) => {
  const { loggedIn, ready, refresh } = useAuth()

  // 直接访问 ssr:false 页面时插件可能还没跑完，先确保会话已解析
  if (!ready.value) await refresh()

  if (!loggedIn.value) {
    return navigateTo({ path: '/login', query: { from: to.fullPath } })
  }
})
