import { eq, inArray } from 'drizzle-orm'

import { slugify } from '#shared/utils/slugify'

import { db } from '../../db'
import { categories, tags } from '../../db/schema'

/** 标签名 → id 列表；不存在的标签顺手创建。一次最多 12 个。 */
export async function resolveTags(input?: string | null): Promise<number[]> {
  const names = [
    ...new Set(
      (input ?? '')
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 12)
  if (!names.length) return []

  for (const name of names) {
    if (name.length > 60) {
      throw createError({ statusCode: 400, statusMessage: '单个标签最多 60 个字' })
    }
  }

  const existing = await db.select().from(tags).where(inArray(tags.name, names))
  const found = new Map(existing.map((t) => [t.name, t.id]))

  for (const name of names.filter((n) => !found.has(n))) {
    const slug = await uniqueTagSlug(slugify(name))
    const [row] = await db
      .insert(tags)
      .values({ name, slug })
      .onConflictDoNothing({ target: tags.name })
      .returning({ id: tags.id })

    if (row) {
      found.set(name, row.id)
      continue
    }

    const [existingTag] = await db
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.name, name))
      .limit(1)
    if (existingTag) found.set(name, existingTag.id)
  }

  return names.map((name) => found.get(name)!)
}

async function uniqueTagSlug(base: string): Promise<string> {
  let candidate = base
  for (let i = 2; i < 100; i++) {
    const [row] = await db
      .select({ id: tags.id })
      .from(tags)
      .where(inArray(tags.slug, [candidate]))
      .limit(1)
    if (!row) return candidate
    candidate = `${base}-${i}`
  }
  return `${base}-${Date.now()}`
}

/* -------------------------------- 分类写操作 ------------------------------- */

type CategoryInput = {
  name: string
  description?: string
  color: string
  order: number
}

function categoryValues(input: CategoryInput, slug: string) {
  return {
    name: input.name,
    slug,
    description: input.description || null,
    color: input.color,
    order: input.order,
  }
}

export async function createCategory(input: CategoryInput, slug: string) {
  const [row] = await db
    .insert(categories)
    .values(categoryValues(input, slug))
    .returning({ id: categories.id })
  return row!.id
}

export async function updateCategory(id: number, input: CategoryInput, slug: string) {
  await db.update(categories).set(categoryValues(input, slug)).where(eq(categories.id, id))
}

export async function deleteCategory(id: number) {
  await db.delete(categories).where(eq(categories.id, id))
}

/* -------------------------------- 标签写操作 ------------------------------- */

export async function createTag(name: string) {
  const [row] = await db
    .insert(tags)
    .values({ name, slug: slugify(name) })
    .returning({ id: tags.id })
  return row!.id
}

export async function updateTag(id: number, name: string) {
  await db.update(tags).set({ name, slug: slugify(name) }).where(eq(tags.id, id))
}

export async function deleteTag(id: number) {
  // posts_to_tags 有级联删除，直接删标签即可
  await db.delete(tags).where(eq(tags.id, id))
}
