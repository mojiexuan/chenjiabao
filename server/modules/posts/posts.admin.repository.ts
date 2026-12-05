import { and, count, desc, eq, ilike, or } from 'drizzle-orm'

import type { AdminPostDetail, AdminPostRow } from '#shared/types/post'

import { db } from '../../db'
import { categories, postCovers, posts, postsToTags, tags } from '../../db/schema'

export async function getAdminPosts(opts?: {
  status?: 'draft' | 'published'
  search?: string
  limit?: number
  offset?: number
}): Promise<{ items: AdminPostRow[]; total: number }> {
  const { status, search, limit = 20, offset = 0 } = opts ?? {}

  const where = and(
    status ? eq(posts.status, status) : undefined,
    search
      ? or(ilike(posts.title, `%${search}%`), ilike(posts.slug, `%${search}%`))
      : undefined,
  )

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: posts.id,
        title: posts.title,
        slug: posts.slug,
        status: posts.status,
        featured: posts.featured,
        views: posts.views,
        publishedAt: posts.publishedAt,
        updatedAt: posts.updatedAt,
        categoryName: categories.name,
        categoryColor: categories.color,
      })
      .from(posts)
      .leftJoin(categories, eq(posts.categoryId, categories.id))
      .where(where)
      .orderBy(desc(posts.updatedAt))
      .limit(limit)
      .offset(offset),
    db.select({ n: count() }).from(posts).where(where),
  ])

  return { items, total: totalRows[0]?.n ?? 0 }
}

export async function getAdminPost(id: number): Promise<AdminPostDetail | null> {
  const [post] = await db.select().from(posts).where(eq(posts.id, id)).limit(1)
  if (!post) return null

  const [postTags, extraCovers] = await Promise.all([
    db
      .select({ id: tags.id, name: tags.name })
      .from(postsToTags)
      .innerJoin(tags, eq(tags.id, postsToTags.tagId))
      .where(eq(postsToTags.postId, id)),
    // 后台表单要能回填附加封面，顺序按 order
    db
      .select({ url: postCovers.url, width: postCovers.width, height: postCovers.height })
      .from(postCovers)
      .where(eq(postCovers.postId, id))
      .orderBy(postCovers.order),
  ])

  return { ...post, tags: postTags, extraCovers }
}
