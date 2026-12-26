import type { CommentStatus } from '#shared/enums/comment'

import {
  bulkCommentAction as bulkCommentActionInDb,
  deleteComment as deleteCommentInDb,
  getAdminComments,
  parentCommentExists,
  setCommentStatus as setCommentStatusInDb,
} from './comments.admin.repository'
import {
  approvedParentExists,
  createComment,
  getApprovedComments,
  getLiveCommentTarget,
  getUserComments,
} from './comments.repository'
import type {
  AuthorReplyInput,
  SubmitCommentInput,
  SubmitCommentResult,
} from './comments.types'
import type { AdminCommentList, CommentPage, UserCommentPage } from './comments.vo'

type CommentPagination = { page: number; perPage: number }

export function listApprovedComments(
  postId: number,
  pagination: CommentPagination = { page: 1, perPage: 10 },
): Promise<CommentPage> {
  return getApprovedComments(postId, pagination)
}

export function listMyComments(userId: number, pagination: CommentPagination): Promise<UserCommentPage> {
  return getUserComments(userId, pagination)
}

export function listAdminComments(query: {
  status?: CommentStatus
  search?: string
  page: number
  limit: number
}): Promise<AdminCommentList> {
  const { page, limit, status, search } = query
  return getAdminComments({ status, search, limit, offset: (page - 1) * limit })
}

/**
 * 访客/登录用户留言。
 *
 * 规则顺序要和接口层原来的校验顺序一致：先确认文章可见，再确认父评论可回复。
 * 自动过审的两条来源也在这里合并 —— 超管发言，或站点关掉了审核。
 */
export async function submitComment(input: SubmitCommentInput): Promise<SubmitCommentResult> {
  const post = await getLiveCommentTarget(input.postId)
  if (!post) return { ok: false, reason: 'post-unavailable' }

  if (input.parentId && !(await approvedParentExists(input.parentId, input.postId))) {
    return { ok: false, reason: 'parent-unavailable' }
  }

  const autoApprove = input.isAdmin || !input.requireApproval

  await createComment({
    postId: input.postId,
    parentId: input.parentId,
    userId: input.userId,
    authorName: input.authorName,
    authorEmail: input.authorEmail,
    authorWebsite: input.authorWebsite,
    content: input.content,
    status: autoApprove ? 'approved' : 'pending',
    isAuthor: input.isAdmin,
    ipHash: input.ipHash,
    userAgent: input.userAgent,
  })

  return { ok: true, autoApprove, post }
}

/** 站长自己回复，标记为作者且免审核。父评论不存在时返回 false，由接口层报 404。 */
export async function createAuthorReply(input: AuthorReplyInput): Promise<boolean> {
  if (!(await parentCommentExists(input.parentId, input.postId))) return false

  await createComment({
    postId: input.postId,
    parentId: input.parentId,
    authorName: input.authorName,
    authorEmail: input.authorEmail,
    content: input.content,
    status: 'approved',
    isAuthor: true,
  })

  return true
}

export async function setCommentStatus(id: number, status: CommentStatus) {
  await setCommentStatusInDb(id, status)
}

export async function deleteComment(id: number) {
  await deleteCommentInDb(id)
}

export async function bulkCommentAction(
  ids: number[],
  action: 'delete' | 'approve' | 'spam' | 'pending',
) {
  await bulkCommentActionInDb(ids, action)
}
