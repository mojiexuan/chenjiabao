import { eq } from 'drizzle-orm'

import type { PostInput } from '#shared/schemas/content'

import { db } from '../db'
import { postCovers } from '../db/schema'

/**
 * 附加封面整体重建，不做逐条 diff。
 *
 * 封面是有序列表，diff 要同时处理增删和重排，比整删整插复杂得多，
 * 而这张表每篇文章最多 8 行 —— 省下的那点写入不值得引入排序 bug。
 * 创建和更新两个接口共用，避免两边各写一遍逐渐漂移。
 */
export async function syncPostCovers(postId: number, covers: PostInput['extraCovers']) {
  await db.delete(postCovers).where(eq(postCovers.postId, postId))
  if (!covers.length) return

  await db.insert(postCovers).values(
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
