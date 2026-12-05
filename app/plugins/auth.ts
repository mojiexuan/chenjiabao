/**
 * 会话初始化。
 *
 * SSR 时阻塞取一次并随 payload 下发，页头不会先渲染成「未登录」再跳变。
 * /admin/** 是 ssr:false，此时 payload 为空，在浏览器侧阻塞取一次 ——
 * 后台页面全都依赖权限判断，这一步不能是非阻塞的。
 */
export default defineNuxtPlugin(async (nuxtApp) => {
  const { refresh, ready } = useAuth()

  if (import.meta.server) {
    await refresh()
    return
  }

  /*
   * 旧版本把 JWT 存在 localStorage，切到 Cookie-only 后清掉残留：
   * 那份 token 还有 30 天有效期，留着等于给 XSS 留了一扇门。
   */
  try {
    localStorage.removeItem('mjx_token')
  } catch {
    // 隐私模式下 localStorage 可能不可用，忽略
  }

  // 有 SSR 产物说明 payload 里已带上会话（Cookie 在），不用再请求
  if (nuxtApp.payload.serverRendered && ready.value) return

  await refresh()
})
