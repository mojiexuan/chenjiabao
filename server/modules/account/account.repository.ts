import { and, eq, gt, isNull, sql } from 'drizzle-orm'

import type { AccountProfile, AccountProfileSummary } from '#shared/types/account'

import { db } from '../../db'
import { sessions, users } from '../../db/schema'
import type { AccountProfileInput, AccountSessionRow } from './account.types'

/** 会话里只存了精简字段，bio 和注册时间要回库取 */
export async function getAccountProfile(userId: number): Promise<AccountProfile | null> {
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      avatar: users.avatar,
      bio: users.bio,
      role: users.role,
      createdAt: users.createdAt,
      lastLoginAt: users.lastLoginAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  return row ?? null
}

/** 返回更新后的精简资料，账号已不存在时返回 null */
export async function updateAccountProfile(
  userId: number,
  input: AccountProfileInput,
): Promise<AccountProfileSummary | null> {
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

/** 未吊销且未过期的会话，最近活动的排前面 */
export async function listActiveSessions(userId: number): Promise<AccountSessionRow[]> {
  return db
    .select({
      id: sessions.id,
      tokenHash: sessions.tokenHash,
      userAgent: sessions.userAgent,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      createdAt: sessions.createdAt,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, userId),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .orderBy(sql`${sessions.lastSeenAt} DESC`)
}

/**
 * 下线某个设备。
 *
 * where 里同时限定 `userId` —— 只按 id 更新的话，拿到别人的会话 id
 * 就能把别人踢下线。改成「不属于自己就当不存在」，顺便也不泄露 id 是否存在。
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
