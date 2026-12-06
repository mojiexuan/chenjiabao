import { count, eq, sql } from 'drizzle-orm'

import { db } from '../db'
import { users, type User } from '../db/schema'
import { getEnv } from './env'

/** 邮箱前缀当默认昵称：zhangsan@x.com → zhangsan */
function defaultNameFrom(email: string): string {
  const prefix = email.split('@')[0] ?? 'user'
  return prefix.slice(0, 100) || 'user'
}

function adminEmail(): string | null {
  return getEnv().ADMIN_EMAIL?.trim().toLowerCase() || null
}

function roleFor(email: string, userCount: number, superCount: number): User['role'] {
  const configuredAdmin = adminEmail()
  if (configuredAdmin) {
    return email.toLowerCase() === configuredAdmin && superCount === 0 ? 'super_admin' : 'user'
  }
  return userCount === 0 ? 'super_admin' : 'user'
}

/**
 * 按邮箱找用户，不存在就创建。
 * 配置 ADMIN_EMAIL 时只有该邮箱能成为超管；未配置时保留「首个用户」的兼容规则。
 */
export async function findOrCreateUser(email: string): Promise<{
  user: User
  created: boolean
}> {
  const normalized = email.trim().toLowerCase()
  const [existing] = await db.select().from(users).where(eq(users.email, normalized)).limit(1)

  if (existing) {
    // 兼容先有普通账号、后补 ADMIN_EMAIL 的情况
    if (
      adminEmail() === normalized &&
      existing.role !== 'super_admin'
    ) {
      const [superRow] = await db
        .select({ n: count() })
        .from(users)
        .where(eq(users.role, 'super_admin'))
      if (Number(superRow?.n ?? 0) === 0) {
        const [promoted] = await db
          .update(users)
          .set({ role: 'super_admin', lastLoginAt: new Date() })
          .where(eq(users.id, existing.id))
          .returning()
        return { user: promoted!, created: false }
      }
    }

    const now = new Date()
    await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, existing.id))
    return { user: { ...existing, lastLoginAt: now }, created: false }
  }

  return db.transaction(async (tx) => {
    // 固定的锁 key，所有注册请求在这里排队
    await tx.execute(sql`SELECT pg_advisory_xact_lock(913377)`)

    // 拿到锁后重查一次，可能已经被别的请求创建了
    const [raced] = await tx.select().from(users).where(eq(users.email, normalized)).limit(1)
    if (raced) {
      const now = new Date()
      await tx.update(users).set({ lastLoginAt: now }).where(eq(users.id, raced.id))
      return { user: { ...raced, lastLoginAt: now }, created: false }
    }

    const [tally] = await tx.select({ n: count() }).from(users)
    const [superTally] = await tx
      .select({ n: count() })
      .from(users)
      .where(eq(users.role, 'super_admin'))
    const role = roleFor(normalized, Number(tally?.n ?? 0), Number(superTally?.n ?? 0))

    const [created] = await tx
      .insert(users)
      .values({
        email: normalized,
        name: defaultNameFrom(normalized),
        role,
        lastLoginAt: new Date(),
      })
      .returning()

    return { user: created!, created: true }
  })
}
