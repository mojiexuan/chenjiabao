/**
 * 会话初始化。
 *
 * SSR 直接读服务端 middleware 解析好的用户，随 payload 下发，页头不会先
 * 渲染成「未登录」再跳变。/admin/** 是 ssr:false，payload 为空，
 * 在浏览器侧阻塞取一次 —— 后台页面全都依赖权限判断，这一步不能省。
 */
export default defineNuxtPlugin(async () => {
  const { refresh, ready, user } = useAuth()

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

  // SSR 已带上用户就直接用；否则（SSR 没读到 Cookie、后台 SPA）补一次
  if (ready.value && user.value) return

  await refresh()
})
