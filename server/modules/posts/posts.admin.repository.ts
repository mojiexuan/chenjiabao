import { and, count, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm'

import type { PostStatus } from '#shared/enums/post'
import type { PostInput } from '#shared/schemas/content'

import { db } from '../../db'
import { categories, postCovers, posts, postsToTags, tags, type NewPost } from '../../db/schema'

export async function getAdminPosts(opts?: {
  status?: 'draft' | 'published'
  search?: string
  limit?: number
  offset?: number
}) {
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

export async function getAdminPost(id: number) {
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

export async function postSlugExists(slug: string, excludeId?: number) {
  const [row] = await db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.slug, slug), excludeId ? ne(posts.id, excludeId) : undefined))
    .limit(1)
  return Boolean(row)
}

/** 更新前要拿旧 slug 判断是否改名、拿旧 publishedAt 保留首发时间 */
export async function getPostSlugState(id: number) {
  const [current] = await db
    .select({ slug: posts.slug, publishedAt: posts.publishedAt })
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1)
  return current ?? null
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** 附加封面整体重建；调用方负责事务边界 */
async function syncPostCovers(tx: Tx, postId: number, covers: PostInput['extraCovers']) {
  await tx.delete(postCovers).where(eq(postCovers.postId, postId))
  if (!covers.length) return

  await tx.insert(postCovers).values(
    covers.map((c, i) => ({
      postId,
      url: c.url,
      width: c.width ?? null,
      height: c.height ?? null,
      order: i,
    })),
  )
}

/** 文章、标签关联和附加封面作为一个整体写入。 */
export async function savePost(
  values: NewPost,
  tagIds: number[],
  covers: PostInput['extraCovers'],
  id?: number,
) {
  return db.transaction(async (tx) => {
    let postId = id
    if (postId === undefined) {
      const [row] = await tx.insert(posts).values(values).returning({ id: posts.id })
      if (!row) throw new Error('文章创建失败')
      postId = row.id
    } else {
      await tx.update(posts).set(values).where(eq(posts.id, postId))
      await tx.delete(postsToTags).where(eq(postsToTags.postId, postId))
    }

    if (tagIds.length) {
      await tx.insert(postsToTags).values(tagIds.map((tagId) => ({ postId, tagId })))
    }
    await syncPostCovers(tx, postId, covers)
    return { id: postId, slug: values.slug }
  })
}

export async function deletePost(id: number) {
  const [deleted] = await db.delete(posts).where(eq(posts.id, id)).returning({ slug: posts.slug })
  return deleted?.slug ?? null
}

export async function getPostFlags(id: number) {
  const [row] = await db
    .select({ status: posts.status, featured: posts.featured, publishedAt: posts.publishedAt })
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1)
  return row ?? null
}

export async function updatePostFlags(
  id: number,
  values: { featured: boolean } | { status: PostStatus; publishedAt: Date | null },
) {
  await db.update(posts).set(values).where(eq(posts.id, id))
}

export async function deletePosts(ids: number[]) {
  await db.delete(posts).where(inArray(posts.id, ids))
}

export async function setPostsStatus(ids: number[], status: PostStatus) {
  await db
    .update(posts)
    .set({
      status,
      publishedAt: status === 'published' ? sql`COALESCE(${posts.publishedAt}, NOW())` : null,
      updatedAt: new Date(),
    })
    .where(inArray(posts.id, ids))
}

export async function setPostsFeatured(ids: number[], featured: boolean) {
  await db.update(posts).set({ featured, updatedAt: new Date() }).where(inArray(posts.id, ids))
}
