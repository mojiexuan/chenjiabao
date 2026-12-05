import type { UserRole } from '#shared/enums/user'

/** 后台用户列表行：带评论数和登录时间。 */
export type AdminUserRow = {
  id: number
  email: string
  name: string
  avatar: string | null
  bio: string | null
  role: UserRole
  lastLoginAt: string | Date | null
  createdAt: string | Date
  commentCount: number
}

/** 删除用户的结果分类，HTTP 语义由接口层决定。 */
export type DeleteUserOutcome = 'deleted' | 'self' | 'not-found' | 'super-admin'
