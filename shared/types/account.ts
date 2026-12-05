import type { UserRole } from '../enums/user'

/** 个人中心资料。会话里只带精简字段，这里回库取完整资料。 */
export type AccountProfile = {
  id: number
  email: string
  name: string
  avatar: string | null
  bio: string | null
  role: UserRole
  createdAt: string | Date
  lastLoginAt: string | Date | null
}

/** 保存资料后返回的精简用户，前端拿它更新本地状态。 */
export type AccountProfileSummary = {
  id: number
  email: string
  name: string
  avatar: string | null
  role: UserRole
}

/** 登录设备列表项。token 哈希不下发，只标出当前设备。 */
export type AccountSession = {
  id: number
  userAgent: string | null
  lastSeenAt: string | Date
  expiresAt: string | Date
  createdAt: string | Date
  current: boolean
}
