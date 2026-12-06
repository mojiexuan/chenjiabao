import { and, count, desc, eq, ilike, notInArray, or, sql } from 'drizzle-orm'

import type { AdjacentPosts } from '#shared/types/post'

import { db } from '../../db'
import { categories, postCovers, posts, postsToTags, tags } from '../../db/schema'

export const POST_SELECTION = {
  id: posts.id,
  slug: posts.slug,
  title: posts.title,
  excerpt: posts.excerpt,
  coverImage: posts.coverImage,
  publishedAt: posts.publishedAt,
  views: posts.views,
  readingTime: posts.readingTime,
  featured: posts.featured,
  category: {
    slug: categories.slug,
    name: categories.name,
    color: categories.color,
  },
}

/**
 * 「文章已对外可见」的唯一定义：已发布**且**发布时间已到。
 *
 * 只判 `status = 'published'` 是不够的 —— 后台允许填未来时间；
 * 漏掉时间比对，定时发布就会立刻出现在列表、详情、sitemap 和 RSS 里。
 */
export function livePostFilter() {
  return and(eq(posts.status, 'published'), sql`${posts.publishedAt} <= NOW()`)!
}

export async function getPosts(
  opts: {
    page?: number
    perPage?: number
    categorySlug?: string
    tagSlug?: string
    q?: string
    featuredOnly?: boolean
    /** feed/首页只要列表时跳过 COUNT(*) */
    withTotal?: boolean
  } = {},
) {
  const page = Math.max(1, opts.page ?? 1)
  const perPage = Math.min(100, opts.perPage ?? 10)
  const filters = [livePostFilter()]

  if (opts.featuredOnly) filters.push(eq(posts.featured, true))
  if (opts.categorySlug) filters.push(eq(categories.slug, opts.categorySlug))
  if (opts.q) {
    const kw = `%${opts.q}%`
    filters.push(or(ilike(posts.title, kw), ilike(posts.excerpt, kw))!)
  }
  if (opts.tagSlug) {
    filters.push(
      sql`EXISTS (SELECT 1 FROM ${postsToTags} JOIN ${tags} ON ${tags.id} = ${postsToTags.tagId}
          WHERE ${postsToTags.postId} = ${posts.id} AND ${tags.slug} = ${opts.tagSlug})`,
    )
  }

  const where = and(...filters)
  const itemsQuery = db
    .select(POST_SELECTION)
    .from(posts)
    .leftJoin(categories, eq(posts.categoryId, categories.id))
    .where(where)
    .orderBy(desc(posts.publishedAt))
    .limit(perPage)
    .offset((page - 1) * perPage)

  if (opts.withTotal === false) {
    const items = await itemsQuery
    return { items, total: 0, page, perPage, totalPages: 1 }
  }

  const [items, totalRow] = await Promise.all([
    itemsQuery,
    db
      .select({ value: count() })
      .from(posts)
      .leftJoin(categories, eq(posts.categoryId, categories.id))
      .where(where),
  ])

  const total = totalRow[0]?.value ?? 0
  return { items, total, page, perPage, totalPages: Math.ceil(total / perPage) }
}

/** 只取 id，用于「按 slug 校验文章可见后再做别的事」。 */
export async function getPostIdBySlug(slug: string) {
  const [row] = await db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.slug, slug), livePostFilter()))
    .limit(1)
  return row ?? null
}

const POST_DETAIL_SELECTION = {
  id: posts.id,
  slug: posts.slug,
  title: posts.title,
  excerpt: posts.excerpt,
  content: posts.content,
  coverImage: posts.coverImage,
  categoryId: posts.categoryId,
  publishedAt: posts.publishedAt,
  updatedAt: posts.updatedAt,
  views: posts.views,
  readingTime: posts.readingTime,
  seoTitle: posts.seoTitle,
  seoDescription: posts.seoDescription,
  ogImage: posts.ogImage,
}

export async function getPostBySlug(slug: string) {
  const [post] = await db
    .select(POST_DETAIL_SELECTION)
    .from(posts)
    .where(and(eq(posts.slug, slug), livePostFilter()))
    .limit(1)
  if (!post) return null

  const [category, postTags, extraCovers] = await Promise.all([
    post.categoryId
      ? db
          .select({ slug: categories.slug, name: categories.name, color: categories.color })
          .from(categories)
          .where(eq(categories.id, post.categoryId))
          .limit(1)
      : Promise.resolve([]),
    db
      .select({ slug: tags.slug, name: tags.name })
      .from(postsToTags)
      .innerJoin(tags, eq(tags.id, postsToTags.tagId))
      .where(eq(postsToTags.postId, post.id)),
    db
      .select({ url: postCovers.url, width: postCovers.width, height: postCovers.height })
      .from(postCovers)
      .where(eq(postCovers.postId, post.id))
      .orderBy(postCovers.order),
  ])

  // 横幅要完整封面列表：主封面排第一，其余来自副表
  const covers = [
    ...(post.coverImage ? [{ url: post.coverImage, width: null, height: null }] : []),
    ...extraCovers,
  ]

  return { ...post, category: category[0] ?? null, tags: postTags, covers }
}

/** sitemap 专用：不分页，只取 slug 和更新时间 */
export async function getSitemapPosts() {
  return db
    .select({ slug: posts.slug, updatedAt: posts.updatedAt, publishedAt: posts.publishedAt })
    .from(posts)
    .where(livePostFilter())
    .orderBy(desc(posts.publishedAt))
}

export async function incrementViews(postId: number) {
  await db
    .update(posts)
    .set({ views: sql`${posts.views} + 1` })
    .where(eq(posts.id, postId))
}

/** 同分类优先，不足时用最新文章补齐 */
export async function getRelatedPosts(
  postId: number,
  categoryId: number | null,
  limit = 3,
) {
  const sameCategory = categoryId
    ? await db
        .select(POST_SELECTION)
        .from(posts)
        .leftJoin(categories, eq(posts.categoryId, categories.id))
        .where(
          and(
            livePostFilter(),
            eq(posts.categoryId, categoryId),
            notInArray(posts.id, [postId]),
          ),
        )
        .orderBy(desc(posts.publishedAt))
        .limit(limit)
    : []

  if (sameCategory.length >= limit) return sameCategory

  const excludeIds = [postId, ...sameCategory.map((p) => p.id)]
  const filler = await db
    .select(POST_SELECTION)
    .from(posts)
    .leftJoin(categories, eq(posts.categoryId, categories.id))
    .where(and(livePostFilter(), notInArray(posts.id, excludeIds)))
    .orderBy(desc(posts.publishedAt))
    .limit(limit - sameCategory.length)

  return [...sameCategory, ...filler]
}

export async function getAdjacentPosts(publishedAt: Date | null): Promise<AdjacentPosts> {
  if (!publishedAt) return { prev: null, next: null }
  const [prev, next] = await Promise.all([
    db
      .select({ slug: posts.slug, title: posts.title })
      .from(posts)
      .where(and(livePostFilter(), sql`${posts.publishedAt} < ${publishedAt.toISOString()}`))
      .orderBy(desc(posts.publishedAt))
      .limit(1),
    db
      .select({ slug: posts.slug, title: posts.title })
      .from(posts)
      .where(and(livePostFilter(), sql`${posts.publishedAt} > ${publishedAt.toISOString()}`))
      .orderBy(posts.publishedAt)
      .limit(1),
  ])
  return { prev: prev[0] ?? null, next: next[0] ?? null }
}

/** OG 图要的元信息；草稿和不存在的文章不给图。 */
export async function getPostOgMeta(slug: string) {
  const [post] = await db
    .select({
      title: posts.title,
      publishedAt: posts.publishedAt,
      readingTime: posts.readingTime,
      categoryName: categories.name,
    })
    .from(posts)
    .leftJoin(categories, eq(posts.categoryId, categories.id))
    .where(and(eq(posts.slug, slug), livePostFilter()))
    .limit(1)
  return post ?? null
}
