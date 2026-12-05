import type { UserRole } from '~~/server/db/schema'

export type SessionUser = {
  id: number
  email: string
  name: string
  avatar: string | null
  role: UserRole
}

/** 和 Cookie 同名，方便从浏览器里一眼看出是同一串 token */
const TOKEN_KEY = 'mjx_token'

/** 前端存一份 JWT：Cookie 被清掉时还能用它把登录态补回来 */
function readStoredToken(): string | null {
  if (!import.meta.client) return null
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function storeToken(token: string) {
  if (!import.meta.client) return
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    // 隐私模式/存储被禁用时就靠 Cookie，不影响登录
  }
}

function clearStoredToken() {
  if (!import.meta.client) return
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    // 同上
  }
}

/**
 * 会话状态。登录成功后 JWT 同时写进 HttpOnly Cookie 和 localStorage：
 * - Cookie 负责让浏览器和 SSR 自动带上登录态；
 * - localStorage 里的那份供客户端在 Cookie 缺失时用 Bearer 恢复。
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
    const token = readStoredToken()
    try {
      const res = await $fetch<{ user: SessionUser | null }>('/api/auth/session', {
        headers: {
          ...(import.meta.server ? useRequestHeaders(['cookie']) : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      })
      user.value = res.user
      // token 过期或被吊销了，把本地副本也清掉，别让下次启动又白试一次
      if (!res.user) clearStoredToken()
    } catch {
      user.value = null
    } finally {
      ready.value = true
    }
    return user.value
  }

  /** 登录成功后由 /login 调用：存 token，省掉一次 session 往返 */
  function setToken(token: string) {
    storeToken(token)
  }

  function setUser(next: SessionUser | null) {
    user.value = next
    ready.value = true
  }

  /** 登录成功后返回给 /login 和 auth 插件判断要不要用 Bearer 补一次 */
  function hasStoredToken(): boolean {
    return Boolean(readStoredToken())
  }

  async function logout(redirectTo = '/') {
    try {
      await $fetch('/api/auth/logout', { method: 'POST' })
    } finally {
      // 接口失败也要清本地状态，否则界面显示已登录但请求全 401
      clearStoredToken()
      user.value = null
      await navigateTo(redirectTo)
    }
  }

  return { user, ready, loggedIn, isAdmin, refresh, setToken, setUser, hasStoredToken, logout }
}
