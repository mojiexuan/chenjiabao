import { and, count, desc, eq, inArray } from 'drizzle-orm'

import type {
  AdminCategoryRow,
  AdminTagRow,
  CategoryWithCount,
  TagWithCount,
} from '#shared/types/taxonomy'

import { db } from '../../db'
import { livePostFilter } from '../../db/filters/posts'
import { categories, posts, postsToTags, tags } from '../../db/schema'

export async function getCategoriesWithCount(): Promise<CategoryWithCount[]> {
  return db
    .select({
      id: categories.id,
      slug: categories.slug,
      name: categories.name,
      description: categories.description,
      color: categories.color,
      postCount: count(posts.id),
    })
    .from(categories)
    .leftJoin(posts, and(eq(posts.categoryId, categories.id), livePostFilter()))
    .groupBy(categories.id)
    .orderBy(categories.order, categories.id)
}

export async function getCategoryBySlug(slug: string) {
  const [row] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1)
  return row ?? null
}

/** 计数口径和分类一致：只数对外可见的文章 */
export async function getTagsWithCount(): Promise<TagWithCount[]> {
  const postCount = count(posts.id)
  return db
    .select({ slug: tags.slug, name: tags.name, postCount })
    .from(tags)
    .leftJoin(postsToTags, eq(postsToTags.tagId, tags.id))
    .leftJoin(posts, and(eq(posts.id, postsToTags.postId), livePostFilter()))
    .groupBy(tags.id)
    .orderBy(desc(postCount), tags.id)
}

export async function getTagBySlug(slug: string) {
  const [row] = await db.select().from(tags).where(eq(tags.slug, slug)).limit(1)
  return row ?? null
}

/** 后台分类行：完整字段 + 文章数，编辑表单要回填 order/createdAt */
export async function getAdminCategories(): Promise<AdminCategoryRow[]> {
  return db
    .select({
      id: categories.id,
      slug: categories.slug,
      name: categories.name,
      description: categories.description,
      color: categories.color,
      order: categories.order,
      createdAt: categories.createdAt,
      postCount: count(posts.id),
    })
    .from(categories)
    .leftJoin(posts, eq(posts.categoryId, categories.id))
    .groupBy(categories.id)
    .orderBy(categories.order, categories.id)
}

export async function getAdminTags(): Promise<AdminTagRow[]> {
  return db
    .select({
      id: tags.id,
      slug: tags.slug,
      name: tags.name,
      postCount: count(postsToTags.postId),
    })
    .from(tags)
    .leftJoin(postsToTags, eq(postsToTags.tagId, tags.id))
    .groupBy(tags.id)
    .orderBy(tags.name)
}

export async function countCategoryPosts(id: number) {
  const [used] = await db.select({ n: count() }).from(posts).where(eq(posts.categoryId, id))
  return used?.n ?? 0
}

type CategoryValues = typeof categories.$inferInsert

export async function insertCategory(values: CategoryValues) {
  const [row] = await db.insert(categories).values(values).returning({ id: categories.id })
  return row!.id
}

export async function updateCategory(id: number, values: CategoryValues) {
  await db.update(categories).set(values).where(eq(categories.id, id))
}

export async function deleteCategory(id: number) {
  await db.delete(categories).where(eq(categories.id, id))
}

export async function getTagsByName(names: string[]) {
  return db.select({ id: tags.id, name: tags.name }).from(tags).where(inArray(tags.name, names))
}

/** 另一个请求可能刚好创建了同名标签，取回那条记录的 id。 */
export async function insertOrFindTag(name: string, slug: string) {
  const [row] = await db
    .insert(tags)
    .values({ name, slug })
    .onConflictDoNothing({ target: tags.name })
    .returning({ id: tags.id })
  if (row) return row.id

  const [existing] = await db.select({ id: tags.id }).from(tags).where(eq(tags.name, name)).limit(1)
  if (!existing) throw new Error('标签创建失败')
  return existing.id
}

export async function insertTag(name: string, slug: string) {
  const [row] = await db.insert(tags).values({ name, slug }).returning({ id: tags.id })
  return row!.id
}

export async function updateTag(id: number, name: string, slug: string) {
  await db.update(tags).set({ name, slug }).where(eq(tags.id, id))
}

export async function deleteTag(id: number) {
  // posts_to_tags 有级联删除，直接删标签即可
  await db.delete(tags).where(eq(tags.id, id))
}
