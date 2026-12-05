import { and, count, desc, eq } from 'drizzle-orm'

import type {
  AdminCategoryRow,
  AdminTagRow,
  CategoryWithCount,
  TagWithCount,
} from '#shared/types/taxonomy'

import { db } from '../../db'
import { categories, posts, postsToTags, tags } from '../../db/schema'
import { livePostFilter } from '../posts/posts.repository'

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
