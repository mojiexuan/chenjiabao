import type { UserCommentPage } from '#shared/types/comment'
import type {
  AccountProfile,
  AccountProfileSummary,
  AccountSession,
} from '#shared/types/account'

import { http, request } from './client'

export const ME_PATH = '/api/me'
export const ME_AVATAR_PATH = '/api/me/avatar'
export const ME_SESSIONS_PATH = '/api/me/sessions'
export const ME_COMMENTS_PATH = '/api/me/comments'

export type { AccountProfile, AccountSession }

export type AccountProfileInput = {
  name: string
  avatar?: string
  bio?: string
}

export type AccountSessionList = {
  sessions: AccountSession[]
}

export type AccountProfileUpdateResponse = {
  ok: true
  /** 服务端只回更新后的精简字段，完整资料由页面重新拉。 */
  user: AccountProfileSummary
}

export const meApi = {
  profilePath: ME_PATH,
  profile: () => request<AccountProfile>(ME_PATH),
  update: (body: AccountProfileInput) => http.put<AccountProfileUpdateResponse>(ME_PATH, body),
  uploadAvatar: (body: FormData) =>
    http.post<{ ok: true; url: string }>(ME_AVATAR_PATH, body),

  sessionsPath: ME_SESSIONS_PATH,
  sessions: () => request<AccountSessionList>(ME_SESSIONS_PATH),
  revokeSession: (id: number) => http.del<{ ok: true }>(`${ME_SESSIONS_PATH}/${id}`),

  commentsPath: ME_COMMENTS_PATH,
  comments: (query: { page?: number; perPage?: number } = {}) =>
    request<UserCommentPage>(ME_COMMENTS_PATH, { query }),
}
