import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm'

import type {
  CommentPage,
  CommentTarget,
  UserCommentPage,
} from '#shared/types/comment'

import { db } from '../../db'
import { comments, posts } from '../../db/schema'
import { decryptSensitive, encryptSensitive, hashEmail } from '../../utils/crypto'
import { livePostFilter } from '../posts/posts.repository'
import type { NewComment } from './comments.types'

const COMMENT_SELECTION = {
  id: comments.id,
  parentId: comments.parentId,
  authorName: comments.authorName,
  authorWebsite: comments.authorWebsite,
  content: comments.content,
  isAuthor: comments.isAuthor,
  createdAt: comments.createdAt,
  authorEmail: comments.authorEmail,
}

/** 公开 DTO 只下发邮箱哈希，原邮箱留在服务端 */
function stripEmail<T extends { authorEmail: string }>({
  authorEmail,
  ...rest
}: T): Omit<T, 'authorEmail'> & { emailHash: string } {
  return { ...rest, emailHash: hashEmail(decryptSensitive(authorEmail)) }
}

/**
 * 给定一批顶层评论 id，递归取出它们下面的所有后代 id。
 *
 * 用 SQL 递归 CTE 而不是「取回全部评论再在 JS 里筛」——
 * 后者在评论量大的文章上会把分页的意义抵消掉（每页都要拉全表）。
 *
 * rootIds 是刚从库里查出来的整数主键，不是用户输入，拼进 SQL 无注入风险；
 * 仍然过一遍 Number 断言防止将来有人把它接到别的来源上。
 */
function descendantIdsOf(postId: number, rootIds: number[]) {
  const ids = rootIds.map((id) => {
    if (!Number.isInteger(id)) throw new Error('rootIds 必须是整数')
    return id
  })

  return sql<number>`(
    WITH RECURSIVE tree AS (
      SELECT id FROM comments
        WHERE post_id = ${postId} AND parent_id IN (${sql.raw(ids.join(','))})
      UNION ALL
      SELECT c.id FROM comments c JOIN tree t ON c.parent_id = t.id
    )
    SELECT id FROM tree
  )`
}

/**
 * 按页取评论。
 *
 * **分页的是顶层评论**，每个顶层评论的全部回复一次性带回来 ——
 * 回复分页会让「展开更多回复」套在「加载更多评论」里，两层分页很难做对，
 * 而单条评论的回复通常只有几条。
 *
 * 为什么用两次查询而不是 join：一次 join 出来的行数是「顶层 × 回复」，
 * 分页 limit 会作用在合并后的行上，切出来的页大小不对。
 */
export async function getApprovedComments(
  postId: number,
  opts: { page?: number; perPage?: number } = {},
): Promise<CommentPage> {
  const page = Math.max(1, opts.page ?? 1)
  const perPage = Math.min(50, opts.perPage ?? 10)

  const base = and(eq(comments.postId, postId), eq(comments.status, 'approved'))

  // 顶层评论：新的在前；两个计数用 FILTER 合成一次查询
  const [roots, countRows] = await Promise.all([
    db
      .select(COMMENT_SELECTION)
      .from(comments)
      .where(and(base, isNull(comments.parentId)))
      .orderBy(desc(comments.createdAt))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db
      .select({
        totalRoots: sql<number>`count(*) filter (where ${comments.parentId} is null)`,
        total: count(),
      })
      .from(comments)
      .where(base),
  ])

  const rootIds = roots.map((r) => r.id)

  /*
   * 取这些顶层评论下的**所有后代**，不限层数。
   * 前端只渲染两层，更深的会被拉平并显示「回复 @某人」——
   * 但数据必须完整取回，否则第三层往下的评论会凭空消失。
   */
  const descendants = rootIds.length
    ? await db
        .select(COMMENT_SELECTION)
        .from(comments)
        .where(and(base, inArray(comments.id, descendantIdsOf(postId, rootIds))))
        .orderBy(comments.createdAt)
    : []

  return {
    items: [...roots.map(stripEmail), ...descendants.map(stripEmail)],
    /** 顶层评论总数，决定还有没有下一页 */
    totalRoots: Number(countRows[0]?.totalRoots ?? 0),
    /** 含回复的总数，显示在标题上 */
    total: Number(countRows[0]?.total ?? 0),
    page,
    perPage,
  }
}

/** 当前用户自己的评论，包含待审核的，带上所属文章的标题和状态 */
export async function getUserComments(
  userId: number,
  opts: { page: number; perPage: number },
): Promise<UserCommentPage> {
  const { page, perPage } = opts
  const where = eq(comments.userId, userId)

  const [items, [tally]] = await Promise.all([
    db
      .select({
        id: comments.id,
        content: comments.content,
        status: comments.status,
        createdAt: comments.createdAt,
        postSlug: posts.slug,
        postTitle: posts.title,
        postStatus: posts.status,
      })
      .from(comments)
      .innerJoin(posts, eq(comments.postId, posts.id))
      .where(where)
      .orderBy(desc(comments.createdAt))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ n: count() }).from(comments).where(where),
  ])

  const total = Number(tally?.n ?? 0)
  return {
    items,
    page,
    perPage,
    total,
    totalPages: Math.max(1, Math.ceil(total / perPage)),
  }
}

/** 评论目标必须是已上线的文章；草稿和定时发布的不给评 */
export async function getLiveCommentTarget(postId: number): Promise<CommentTarget | null> {
  const [post] = await db
    .select({ id: posts.id, slug: posts.slug, title: posts.title })
    .from(posts)
    .where(and(eq(posts.id, postId), livePostFilter()))
    .limit(1)
  return post ?? null
}

/** 回复的父评论必须属于同一篇文章且已通过审核 */
export async function approvedParentExists(parentId: number, postId: number) {
  const [parent] = await db
    .select({ id: comments.id })
    .from(comments)
    .where(
      and(
        eq(comments.id, parentId),
        eq(comments.postId, postId),
        eq(comments.status, 'approved'),
      ),
    )
    .limit(1)
  return !!parent
}

export async function createComment(values: NewComment) {
  const { authorEmail, ...rest } = values
  await db.insert(comments).values({
    ...rest,
    authorEmail: encryptSensitive(authorEmail),
    authorEmailHash: hashEmail(authorEmail),
  })
}
