import type { UserRole } from '~~/server/db/schema'

export type SessionUser = {
  id: number
  email: string
  name: string
  avatar: string | null
  role: UserRole
}

/**
 * 会话状态。Token 存在 HttpOnly Cookie 里，前端拿不到也不需要拿 ——
 * 浏览器自动带 Cookie，SSR 阶段由 app/plugins/auth.ts 透传。
 *
 * 用户信息统一放 useState，避免每个组件各自发一次 /api/auth/session。
 */
export function useAuth() {
  const user = useState<SessionUser | null>('auth:user', () => null)
  /** null 表示还没查过，用于区分「未登录」和「未知」，避免页面闪烁 */
  const ready = useState<boolean>('auth:ready', () => false)

  const loggedIn = computed(() => Boolean(user.value))
  const isAdmin = computed(() => user.value?.role === 'super_admin')

  /** 从服务端重新拉取会话 */
  async function refresh(): Promise<SessionUser | null> {
    try {
      const res = await $fetch<{ user: SessionUser | null }>('/api/auth/session', {
        headers: import.meta.server ? useRequestHeaders(['cookie']) : undefined,
      })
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
      await $fetch('/api/auth/logout', { method: 'POST' })
    } finally {
      // 接口失败也要清本地状态，否则界面显示已登录但请求全 401
      user.value = null
      await navigateTo(redirectTo)
    }
  }

  return { user, ready, loggedIn, isAdmin, refresh, setUser, logout }
}
