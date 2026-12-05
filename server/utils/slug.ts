import { and, eq, inArray, ne } from 'drizzle-orm'

import { db } from '../db'
import { posts, tags } from '../db/schema'

/** slug 冲突时自动加后缀，避免撞唯一索引报错 */
export async function uniquePostSlug(base: string, excludeId?: number): Promise<string> {
  let candidate = base
  for (let i = 2; i < 100; i++) {
    const rows = await db
      .select({ id: posts.id })
      .from(posts)
      .where(
        excludeId
          ? and(eq(posts.slug, candidate), ne(posts.id, excludeId))
          : eq(posts.slug, candidate),
      )
      .limit(1)
    if (!rows[0]) return candidate
    candidate = `${base}-${i}`
  }
  return `${base}-${Date.now()}`
}

/** 标签按名称 upsert，返回 id 列表 */
export async function resolveTags(input?: string | null): Promise<number[]> {
  const names = (input ?? '')
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12)
  if (!names.length) return []

  const existing = await db.select().from(tags).where(inArray(tags.name, names))
  const found = new Map(existing.map((t) => [t.name, t.id]))

  for (const name of names.filter((n) => !found.has(n))) {
    const slug = await uniqueTagSlug(slugify(name))
    const [row] = await db
      .insert(tags)
      .values({ name, slug })
      .onConflictDoNothing()
      .returning({ id: tags.id })

    if (row) {
      found.set(name, row.id)
    } else {
      // 并发下可能已被别的请求插入，回查一次
      const [existed] = await db.select({ id: tags.id }).from(tags).where(eq(tags.name, name)).limit(1)
      if (existed) found.set(name, existed.id)
    }
  }

  return names.map((n) => found.get(n)).filter((id): id is number => Boolean(id))
}

async function uniqueTagSlug(base: string): Promise<string> {
  let candidate = base
  for (let i = 2; i < 100; i++) {
    const [row] = await db
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.slug, candidate))
      .limit(1)
    if (!row) return candidate
    candidate = `${base}-${i}`
  }
  return `${base}-${Date.now()}`
}

/** Postgres 唯一约束冲突的错误码 */
export const PG_UNIQUE_VIOLATION = '23505'

export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === PG_UNIQUE_VIOLATION
  )
}
