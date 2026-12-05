import type { CommentStatus } from '#shared/enums/comment'
import type { AdminCommentList } from '#shared/types/comment'

import { http, request } from '../client'

export const ADMIN_COMMENTS_PATH = '/api/admin/comments'
export const BULK_COMMENTS_PATH = '/api/admin/bulk/comments'

export type AdminCommentListQuery = {
  status?: CommentStatus
  search?: string
  page?: number
  limit?: number
}

export type BulkCommentAction = 'delete' | 'approve' | 'spam' | 'pending'

export type AdminCommentReplyInput = {
  postId: number
  parentId: number
  content: string
}

export const adminCommentsApi = {
  path: ADMIN_COMMENTS_PATH,
  list: (query: AdminCommentListQuery = {}) =>
    request<AdminCommentList>(ADMIN_COMMENTS_PATH, { query }),
  setStatus: (id: number, status: CommentStatus) =>
    http.patch<{ ok: true; status: CommentStatus }>(`${ADMIN_COMMENTS_PATH}/${id}`, { status }),
  remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_COMMENTS_PATH}/${id}`),
  reply: (body: AdminCommentReplyInput) =>
    http.post<{ ok: true }>(`${ADMIN_COMMENTS_PATH}/reply`, body),
  bulk: (ids: number[], action: BulkCommentAction) =>
    http.post<{ ok: true; affected: number }>(BULK_COMMENTS_PATH, { ids, action }),
}
