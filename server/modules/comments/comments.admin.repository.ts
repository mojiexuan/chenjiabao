import { and, count, desc, eq, ilike, inArray, or } from 'drizzle-orm'

import type { CommentStatus } from '#shared/enums/comment'
import type { AdminCommentList } from '#shared/types/comment'

import { db } from '../../db'
import { comments, posts } from '../../db/schema'
import { decryptSensitive, hashEmail } from '../../utils/crypto'

export async function getAdminComments(opts?: {
  status?: CommentStatus
  search?: string
  limit?: number
  offset?: number
}): Promise<AdminCommentList> {
  const { status, search, limit = 50, offset = 0 } = opts ?? {}

  const where = and(
    status ? eq(comments.status, status) : undefined,
    search
      ? or(
          ilike(comments.authorName, `%${search}%`),
          ilike(comments.content, `%${search}%`),
          // 旧数据是明文邮箱；新数据用哈希精确匹配
          ilike(comments.authorEmail, `%${search}%`),
          eq(comments.authorEmailHash, hashEmail(search)),
        )
      : undefined,
  )

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        id: comments.id,
        postId: comments.postId,
        postTitle: posts.title,
        postSlug: posts.slug,
        authorName: comments.authorName,
        authorEmail: comments.authorEmail,
        authorWebsite: comments.authorWebsite,
        content: comments.content,
        status: comments.status,
        isAuthor: comments.isAuthor,
        createdAt: comments.createdAt,
      })
      .from(comments)
      .leftJoin(posts, eq(comments.postId, posts.id))
      .where(where)
      .orderBy(desc(comments.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ n: count() }).from(comments).where(where),
  ])

  return {
    items: rows.map((row) => ({ ...row, authorEmail: decryptSensitive(row.authorEmail) })),
    total: totalRows[0]?.n ?? 0,
  }
}

/** 后台回复只要求父评论在同一篇文章下，不管审核状态 */
export async function parentCommentExists(parentId: number, postId: number) {
  const [parent] = await db
    .select({ id: comments.id })
    .from(comments)
    .where(and(eq(comments.id, parentId), eq(comments.postId, postId)))
    .limit(1)
  return !!parent
}

export async function setCommentStatus(id: number, status: CommentStatus) {
  await db.update(comments).set({ status }).where(eq(comments.id, id))
}

export async function deleteComment(id: number) {
  await db.delete(comments).where(eq(comments.id, id))
}

export async function bulkCommentAction(
  ids: number[],
  action: 'delete' | 'approve' | 'spam' | 'pending',
) {
  if (action === 'delete') {
    await db.delete(comments).where(inArray(comments.id, ids))
  } else {
    const status = action === 'approve' ? 'approved' : action
    await db.update(comments).set({ status }).where(inArray(comments.id, ids))
  }
}
