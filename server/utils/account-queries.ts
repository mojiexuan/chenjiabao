import { eq } from 'drizzle-orm'

import { db } from '../db'
import { users } from '../db/schema'

/** 会话里只存了精简字段，bio 和注册时间要回库取 */
export async function getAccountProfile(userId: number) {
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
