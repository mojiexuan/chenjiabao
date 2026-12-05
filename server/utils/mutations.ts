import { and, eq, isNull } from 'drizzle-orm'

import { db } from '../db'
import { comments, friendLinks, posts, sessions, users } from '../db/schema'

/*
 * 前台访客 / 登录用户的写操作。和 admin-mutations 一样只管读写库，
 * 限流、开关检查、通知邮件都留在接口层。
 */

/* ---- 评论 ---- */

/** 评论目标必须是已上线的文章；草稿和定时发布的不给评 */
export async function getLiveCommentTarget(postId: number) {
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

export async function createComment(values: {
  postId: number
  parentId: number | null
  userId: number | null
  authorName: string
  authorEmail: string
  authorWebsite: string | null
  content: string
  status: 'approved' | 'pending'
  isAuthor: boolean
  ipHash: string
  userAgent: string | null
}) {
  await db.insert(comments).values(values)
}

/* ---- 友链申请 ---- */

export async function createFriendLinkApplication(input: {
  name: string
  url: string
  avatar?: string
  description: string
  contactEmail: string
}) {
  await db.insert(friendLinks).values({
    name: input.name,
    url: input.url,
    avatar: input.avatar || null,
    description: input.description,
    contactEmail: input.contactEmail,
    status: 'pending',
  })
}

/* ---- 个人中心 ---- */

/** 返回更新后的精简资料，账号已不存在时返回 null */
export async function updateAccountProfile(
  userId: number,
  input: { name: string; avatar?: string; bio?: string },
) {
  const [updated] = await db
    .update(users)
    .set({
      name: input.name,
      avatar: input.avatar || null,
      bio: input.bio || null,
    })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      email: users.email,
      name: users.name,
      avatar: users.avatar,
      role: users.role,
    })
  return updated ?? null
}

/**
 * 下线某个设备。
 *
 * 越权防护的关键在 where 里同时限定 `userId` —— 只按 id 删的话，
 * 拿到别人的会话 id 就能把别人踢下线。改成「不属于自己就当不存在」，
 * 顺便也不泄露这个 id 到底存不存在。
 */
export async function revokeOwnSession(userId: number, sessionId: number) {
  const [revoked] = await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(sessions.id, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)),
    )
    .returning({ id: sessions.id })
  return !!revoked
}
