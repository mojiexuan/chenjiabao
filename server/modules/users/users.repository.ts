import { count, desc, eq, ilike, or } from 'drizzle-orm'

import { db } from '../../db'
import { comments, users } from '../../db/schema'
import type { AdminUserRow } from './users.types'

export async function getAdminUsers(opts?: {
  search?: string
  limit?: number
  offset?: number
}): Promise<{ items: AdminUserRow[]; total: number }> {
  const { search, limit = 20, offset = 0 } = opts ?? {}

  const where = search
    ? or(ilike(users.name, `%${search}%`), ilike(users.email, `%${search}%`))
    : undefined

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        avatar: users.avatar,
        bio: users.bio,
        role: users.role,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        commentCount: count(comments.id),
      })
      .from(users)
      .leftJoin(comments, eq(comments.userId, users.id))
      .where(where)
      .groupBy(users.id)
      .orderBy(desc(users.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ n: count() }).from(users).where(where),
  ])

  return { items, total: totalRows[0]?.n ?? 0 }
}

export async function getUserById(id: number) {
  const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1)
  return target ?? null
}

/** 返回更新后的 { id, name }，没命中返回 null */
export async function renameUser(id: number, name: string) {
  const [updated] = await db
    .update(users)
    .set({ name })
    .where(eq(users.id, id))
    .returning({ id: users.id, name: users.name })
  return updated ?? null
}

export async function deleteUserRecord(id: number) {
  /*
   * comments.userId 是 onDelete: 'set null'，所以删用户不会带走评论。
   * 但评论里的 authorName/authorEmail 是当时的快照，保留它们，
   * 前台看起来就是一条正常的游客评论 —— 比让整条评论消失更合理。
   */
  await db.update(comments).set({ userId: null }).where(eq(comments.userId, id))
  // sessions 是 onDelete: 'cascade'，删用户会连带删掉他的会话记录，
  // 手里的 token 立刻失效，不需要额外吊销。
  await db.delete(users).where(eq(users.id, id))
}
