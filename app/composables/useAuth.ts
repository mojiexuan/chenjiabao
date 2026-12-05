import type { SessionUser } from '#shared/types/user'
import { authApi } from '~/api/auth'

/**
 * 会话状态。
 *
 * 浏览器侧只认 HttpOnly Cookie，JWT 不落到 localStorage：
 * 页面刷新、SSR 和接口请求都由浏览器自动带票，JS 读不到 token。
 * 登录接口仍会在响应体里返回一份 token，那是给脚本用 Bearer 调接口的，
 * 前端不保存它。
 *
 * 用户信息统一放 useState，避免每个组件各自发一次 /api/auth/session。
 */
export function useAuth() {
  const user = useState<SessionUser | null>('auth:user', () => null)
  /** null 表示还没查过，用于区分「未登录」和「未知」，避免页面闪烁 */
  const ready = useState<boolean>('auth:ready', () => false)

  const loggedIn = computed(() => Boolean(user.value))
  const isAdmin = computed(() => user.value?.role === 'super_admin')

  /** 从服务端重新拉取会话。SSR 用 useRequestFetch 自动透传 Cookie */
  /** SSR 直接读服务端解析好的用户；浏览器刷新 / 后台 SPA 再请求会话 */
  async function refresh(): Promise<SessionUser | null> {
    if (import.meta.server) {
      const event = useNuxtApp().ssrContext?.event
      if (event) {
        user.value = (event.context.user as SessionUser | null | undefined) ?? null
        ready.value = true
        return user.value
      }
    }

    try {
      const res = await authApi.session()
      user.value = res.user
    } catch {
      user.value = null
    } finally {
      ready.value = true
    }
    return user.value
  }

  /** 登录成功后由 /login 调用，省掉一次 session 往返 */
  function setUser(next: SessionUser | null) {
    user.value = next
    ready.value = true
  }

  async function logout(redirectTo = '/') {
    try {
      await authApi.logout()
    } finally {
      // 接口失败也要清本地状态，否则界面显示已登录但请求全 401
      user.value = null
      await navigateTo(redirectTo)
    }
  }

  return { user, ready, loggedIn, isAdmin, refresh, setUser, logout }
}
