import type { CommentStatus } from '#shared/enums/comment'

import type { CommentTarget } from '#shared/types/comment'

/** 一条待写入的评论。公开留言和站长回复共用这个结构。 */
export type NewComment = {
  postId: number
  parentId: number | null
  userId?: number | null
  authorName: string
  authorEmail: string
  authorWebsite?: string | null
  content: string
  status: CommentStatus
  isAuthor: boolean
  ipHash?: string | null
  userAgent?: string | null
}

/** 访客/登录用户的留言入参。审核开关和身份由 handler 从会话与设置里取。 */
export type SubmitCommentInput = {
  postId: number
  parentId: number | null
  userId: number | null
  authorName: string
  authorEmail: string
  authorWebsite: string | null
  content: string
  isAdmin: boolean
  requireApproval: boolean
  ipHash: string
  userAgent: string | null
}

/**
 * 留言结果。失败原因是业务语义，HTTP 状态码仍由 handler 决定：
 * 文章不可见 → 404，父评论不可回复 → 400。
 */
export type SubmitCommentResult =
  | { ok: true; autoApprove: boolean; post: CommentTarget }
  | { ok: false; reason: 'post-unavailable' | 'parent-unavailable' }

/** 站长回复入参。 */
export type AuthorReplyInput = {
  postId: number
  parentId: number
  authorName: string
  authorEmail: string
  content: string
}
