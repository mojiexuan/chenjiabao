import type { UserRole } from '../enums/user'

/**
 * 当前登录用户的精简信息。
 * 服务端会话、前端 useAuth、接口返回共用这一个结构。
 */
export type SessionUser = {
  id: number
  email: string
  name: string
  avatar: string | null
  role: UserRole
}
