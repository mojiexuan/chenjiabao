import { count, eq, sql } from 'drizzle-orm'

import { db } from '../db'
import { users, type User } from '../db/schema'

/** 邮箱前缀当默认昵称：zhangsan@x.com → zhangsan */
function defaultNameFrom(email: string): string {
  const prefix = email.split('@')[0] ?? 'user'
  return prefix.slice(0, 100) || 'user'
}

/**
 * 按邮箱找用户，不存在就创建。
 * 系统内第一个用户自动成为超管。
 *
 * 用事务 + advisory lock 串行化「数一下有没有人」这一步 ——
 * 否则两个人同时首次登录，两边都数到 0，就会出现两个超管。
 */
export async function findOrCreateUser(email: string): Promise<{
  user: User
  created: boolean
}> {
  const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1)
  if (existing) {
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, existing.id))
    return { user: { ...existing, lastLoginAt: new Date() }, created: false }
  }

  return db.transaction(async (tx) => {
    // 固定的锁 key，所有注册请求在这里排队
    await tx.execute(sql`SELECT pg_advisory_xact_lock(913377)`)

    // 拿到锁后重查一次，可能已经被别的请求创建了
    const [raced] = await tx.select().from(users).where(eq(users.email, email)).limit(1)
    if (raced) {
      await tx.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, raced.id))
      return { user: { ...raced, lastLoginAt: new Date() }, created: false }
    }

    const [tally] = await tx.select({ n: count() }).from(users)
    const role = Number(tally?.n ?? 0) === 0 ? 'super_admin' : 'user'

    const [created] = await tx
      .insert(users)
      .values({
        email,
        name: defaultNameFrom(email),
        role,
        lastLoginAt: new Date(),
      })
      .returning()

    return { user: created!, created: true }
  })
}
