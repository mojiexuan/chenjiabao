/**
 * 会话初始化。
 *
 * SSR 时阻塞取一次并随 payload 下发，页头不会先渲染成「未登录」再跳变。
 * /admin/** 是 ssr:false，此时 payload 为空，在浏览器侧阻塞取一次 ——
 * 后台页面全都依赖权限判断，这一步不能是非阻塞的。
 */
export default defineNuxtPlugin(async () => {
  const { refresh, ready, user, hasStoredToken } = useAuth()

  if (import.meta.server) {
    await refresh()
    return
  }

  // SSR 已经认得登录态（Cookie 在），payload 直接可用
  if (ready.value && user.value) return

  /*
   * 只有 Cookie、没有 SSR 结果时，浏览器里可能还留着 localStorage 的 token
   * （比如 Cookie 被清掉、或后台是 ssr:false 没有 payload）。
   * 这时用 Bearer 补一次；完全匿名的访问不发这个请求。
   */
  if (!ready.value || hasStoredToken()) await refresh()
})
