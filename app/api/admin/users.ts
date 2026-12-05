import type { UserRole } from '#shared/enums/user'

import { http, request } from '../client'

export const ADMIN_USERS_PATH = '/api/admin/users'

/*
 * 临时类型：shared/types 里还没有后台用户域类型。
 * 待账号契约收口到 shared/types/account.ts 后替换，用户管理页不用动。
 */
export type AdminUserRow = {
  id: number
  email: string
  name: string
  avatar: string | null
  bio: string | null
  role: UserRole
  lastLoginAt: string | null
  createdAt: string
  commentCount: number
}

export type AdminUserList = {
  items: AdminUserRow[]
  total: number
}

export type AdminUserQuery = {
  search?: string
  page?: number
  limit?: number
}

export const adminUsersApi = {
  path: ADMIN_USERS_PATH,
  list: (query: AdminUserQuery = {}) => request<AdminUserList>(ADMIN_USERS_PATH, { query }),
  rename: (id: number, name: string) =>
    http.patch<{ ok: true; user: { id: number; name: string } }>(
      `${ADMIN_USERS_PATH}/${id}`,
      { name },
    ),
  remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_USERS_PATH}/${id}`),
}
