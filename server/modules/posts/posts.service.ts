import { and, eq, inArray, ne, sql } from 'drizzle-orm'

import type { PostInput } from '#shared/schemas/content'
import { excerptFrom, readingTime } from '#shared/utils/format'

import { db } from '../../db'
import { postCovers, posts, postsToTags } from '../../db/schema'
import { isUniqueViolation } from '../../utils/db-errors'
import { resolveTags } from '../taxonomy/taxonomy.service'

/** OG 渲染依赖 satori/resvg；只在写操作时动态加载，别拖慢普通查询 */
async function invalidateOgImages() {
  try {
    const { clearOgCache } = await import('../../utils/og-image')
    await clearOgCache()
  } catch {
    // OG 缓存清不掉不该让文章保存失败，最多是分享图旧一会儿
  }
}

/** 保证 slug 唯一；冲突时追加 -2、-3…… */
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

/** 把表单输入整理成可以直接写库的字段 */
export function buildPostValues(input: PostInput, slug: string, fallbackPublishedAt?: Date | null) {
  const publishedAt =
    input.status === 'published'
      ? input.publishedAt
        ? new Date(input.publishedAt)
        : (fallbackPublishedAt ?? new Date())
      : null

  return {
    title: input.title,
    slug,
    excerpt: input.excerpt?.trim() || excerptFrom(input.content),
    content: input.content,
    coverImage: input.coverImage || null,
    status: input.status,
    featured: input.featured,
    categoryId: input.categoryId ?? null,
    publishedAt,
    readingTime: readingTime(input.content),
    seoTitle: input.seoTitle || null,
    seoDescription: input.seoDescription || null,
    ogImage: input.ogImage || null,
    updatedAt: new Date(),
  }
}

export async function createPost(input: PostInput, slug: string, tagIds: number[]) {
  let created
  try {
    created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(posts)
        .values(buildPostValues(input, slug))
        .returning({ id: posts.id, slug: posts.slug })

      if (!row) throw new Error('文章创建失败')

      if (tagIds.length) {
        await tx.insert(postsToTags).values(tagIds.map((tagId) => ({ postId: row.id, tagId })))
      }
      await syncPostCovers(tx, row.id, input.extraCovers)
      return row
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw createError({ statusCode: 409, statusMessage: 'slug 或标签冲突，请重试' })
    }
    throw error
  }

  await invalidateOgImages()
  return created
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

export async function updatePost(
  id: number,
  input: PostInput,
  slug: string,
  publishedAt: Date | null,
) {
  const tagIds = await resolveTags(input.tagNames)

  try {
    await db.transaction(async (tx) => {
      await tx.update(posts).set(buildPostValues(input, slug, publishedAt)).where(eq(posts.id, id))

      await tx.delete(postsToTags).where(eq(postsToTags.postId, id))
      if (tagIds.length) {
        await tx.insert(postsToTags).values(tagIds.map((tagId) => ({ postId: id, tagId })))
      }

      await syncPostCovers(tx, id, input.extraCovers)
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw createError({ statusCode: 409, statusMessage: 'slug 或标签冲突，请重试' })
    }
    throw error
  }

  await invalidateOgImages()
}

/** 返回被删文章的 slug（接口层拿去清缓存），没命中返回 null */
export async function deletePost(id: number) {
  const [deleted] = await db.delete(posts).where(eq(posts.id, id)).returning({ slug: posts.slug })
  await invalidateOgImages()
  return deleted?.slug ?? null
}

/** 列表页快捷开关：发布/草稿、精选/取消。返回切换后的值，没命中返回 null */
export async function togglePostField(
  id: number,
  field: 'status' | 'featured',
): Promise<{ featured: boolean } | { status: 'draft' | 'published' } | null> {
  const [row] = await db
    .select({ status: posts.status, featured: posts.featured, publishedAt: posts.publishedAt })
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1)
  if (!row) return null

  if (field === 'featured') {
    await db.update(posts).set({ featured: !row.featured }).where(eq(posts.id, id))
    return { featured: !row.featured }
  }

  const next = row.status === 'published' ? 'draft' : 'published'
  await db
    .update(posts)
    .set({
      status: next,
      publishedAt: next === 'published' ? (row.publishedAt ?? new Date()) : null,
    })
    .where(eq(posts.id, id))
  await invalidateOgImages()
  return { status: next }
}

export async function bulkPostAction(
  ids: number[],
  action: 'delete' | 'publish' | 'draft' | 'feature' | 'unfeature',
) {
  if (action === 'delete') {
    await db.delete(posts).where(inArray(posts.id, ids))
  } else if (action === 'publish' || action === 'draft') {
    await db
      .update(posts)
      .set({
        status: action === 'publish' ? 'published' : 'draft',
        publishedAt:
          action === 'publish'
            ? sql`COALESCE(${posts.publishedAt}, NOW())`
            : null,
        updatedAt: new Date(),
      })
      .where(inArray(posts.id, ids))
  } else {
    await db
      .update(posts)
      .set({ featured: action === 'feature', updatedAt: new Date() })
      .where(inArray(posts.id, ids))
  }
  await invalidateOgImages()
}
