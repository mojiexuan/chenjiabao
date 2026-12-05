import type { CommentPage, PublicComment } from '#shared/types/comment'

import { http, request } from './client'
import { postsApi } from './posts'

export const COMMENTS_PATH = '/api/comments'

/** 文章评论分页挂在文章路由下，路径由 posts 域统一维护。 */
export const postCommentsPath = (slug: string) => postsApi.commentsPath(slug)

/** HTTP 传输后 Date 已序列化为字符串，字段与 PublicComment 一致。 */
export type PublicCommentPayload = Omit<PublicComment, 'createdAt'> & { createdAt: string }

export type CommentPagePayload = Omit<CommentPage, 'items'> & { items: PublicCommentPayload[] }

export type CommentSubmitInput = {
  postId: number
  parentId?: number | null
  authorName?: string
  authorEmail?: string
  authorWebsite?: string
  content: string
  nickname?: string
}

export const commentsApi = {
  path: COMMENTS_PATH,
  postCommentsPath,
  /** 评论分页。首屏第一页随文章详情下发，后续页走这里。 */
  postComments: (slug: string, query: { page?: number; limit?: number } = {}) =>
    request<CommentPagePayload>(postCommentsPath(slug), { query }),
  create: (body: CommentSubmitInput) =>
    http.post<{ ok: true; message: string }>(COMMENTS_PATH, body),
}
