import type { PostStatus } from '#shared/enums/post'
import type { PostInput } from '#shared/schemas/content'
import { excerptFrom, formatDate, readingTime } from '#shared/utils/format'
import { slugify } from '#shared/utils/slugify'

import { isUniqueViolation } from '../../utils/db-errors'
import { renderPost } from '../../utils/markdown'
import { checkRateLimit } from '../../utils/rate-limit'
import { getSettings, resolveSiteUrl } from '../../utils/settings'
import { listApprovedComments } from '../comments/comments.service'
import { resolveTags } from '../taxonomy/taxonomy.service'
import * as admin from './posts.admin.repository'
import * as posts from './posts.repository'

export function listPosts(query: {
  page: number
  perPage: number
  q?: string
  category?: string
  tag?: string
  featured?: boolean
}) {
  return posts.getPosts({
    page: query.page,
    perPage: query.perPage,
    q: query.q,
    categorySlug: query.category,
    tagSlug: query.tag,
    featuredOnly: query.featured,
  })
}

/** 首页和订阅源只取前几篇，跳过额外的总数查询。 */
export async function listLatestPosts(limit: number, featuredOnly = false) {
  const { items } = await posts.getPosts({ perPage: limit, featuredOnly, withTotal: false })
  return items
}

export async function getFeedData() {
  const [settings, base, items] = await Promise.all([
    getSettings(),
    resolveSiteUrl(),
    listLatestPosts(50),
  ])
  return { settings, base, items }
}

export function listSitemapPosts() {
  return posts.getSitemapPosts()
}

export function getPostOgMeta(slug: string) {
  return posts.getPostOgMeta(slug)
}

export async function getPostDetail(slug: string) {
  const post = await posts.getPostBySlug(slug)
  if (!post) return null

  const [{ html, toc }, comments, related, adjacent] = await Promise.all([
    renderPost(post),
    listApprovedComments(post.id),
    posts.getRelatedPosts(post.id, post.categoryId, 3),
    posts.getAdjacentPosts(post.publishedAt),
  ])

  // 正文已经渲染成 HTML，原文和查相关文章用的 categoryId 只留在服务端。
  const { content, categoryId, ...rest } = post
  return { post: rest, html, toc, comments, related, adjacent }
}

export async function recordPostView(postId: number, ipHash: string) {
  const fresh = await checkRateLimit(`view:${postId}:${ipHash}`, 1, 24 * 60 * 60_000)
  if (fresh) await posts.incrementViews(postId)
}

/** 先按 slug 检查文章是否上线，不能通过评论接口访问草稿或定时文章。 */
export async function getPostComments(slug: string, page: number, limit: number) {
  const post = await posts.getPostIdBySlug(slug)
  return post ? listApprovedComments(post.id, { page, perPage: limit }) : null
}

export async function getPostExport(slug: string) {
  const [post, settings, base] = await Promise.all([
    posts.getPostBySlug(slug),
    getSettings(),
    resolveSiteUrl(),
  ])
  if (!post) return null

  const url = `${base}/posts/${post.slug}`
  const author = settings.authorName || settings.siteName
  const meta = [
    `- 作者：${author}`,
    post.publishedAt ? `- 发布：${formatDate(post.publishedAt, 'yyyy-MM-dd')}` : null,
    `- 更新：${formatDate(post.updatedAt, 'yyyy-MM-dd')}`,
    post.category ? `- 分类：${post.category.name}` : null,
    post.tags.length ? `- 标签：${post.tags.map((tag) => tag.name).join('、')}` : null,
    `- 原文：${url}`,
  ].filter(Boolean)

  const excerpt = post.excerpt ? `> ${post.excerpt}\n\n` : ''
  const markdown = `# ${post.title}\n\n${excerpt}${meta.join('\n')}\n\n---\n\n${post.content}\n`
  const llm = `# ${post.title}\n\n${meta.join('\n')}\n\n## 摘要\n${post.excerpt || '（无摘要）'}\n\n## 正文\n\n${post.content}\n`

  return { markdown, llm }
}

export function listAdminPosts(query: {
  status?: PostStatus
  search?: string
  page: number
  limit: number
}) {
  const { page, limit, status, search } = query
  return admin.getAdminPosts({ status, search, limit, offset: (page - 1) * limit })
}

export function getAdminPost(id: number) {
  return admin.getAdminPost(id)
}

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
async function uniquePostSlug(base: string, excludeId?: number): Promise<string> {
  let candidate = base
  for (let i = 2; i < 100; i++) {
    if (!(await admin.postSlugExists(candidate, excludeId))) return candidate
    candidate = `${base}-${i}`
  }
  return `${base}-${Date.now()}`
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

async function savePost(input: PostInput, slug: string, id?: number, publishedAt?: Date | null) {
  const tagIds = await resolveTags(input.tagNames)
  const values = buildPostValues(input, slug, publishedAt)
  let saved
  try {
    saved = await admin.savePost(values, tagIds, input.extraCovers, id)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw createError({ statusCode: 409, statusMessage: 'slug 或标签冲突，请重试' })
    }
    throw error
  }

  await invalidateOgImages()
  return saved
}

export async function createPost(input: PostInput) {
  const slug = await uniquePostSlug(slugify(input.slug?.trim() || input.title))
  return savePost(input, slug)
}

export async function updatePost(id: number, input: PostInput) {
  const current = await admin.getPostSlugState(id)
  if (!current) return null

  const desired = slugify(input.slug?.trim() || input.title)
  const slug = desired === current.slug ? current.slug : await uniquePostSlug(desired, id)
  await savePost(input, slug, id, current.publishedAt)
  return { slug, previousSlug: current.slug }
}

export async function deletePost(id: number) {
  const slug = await admin.deletePost(id)
  await invalidateOgImages()
  return slug
}

/** 列表页快捷开关：发布/草稿、精选/取消。返回切换后的值，没命中返回 null */
export async function togglePostField(
  id: number,
  field: 'status' | 'featured',
): Promise<{ featured: boolean } | { status: PostStatus } | null> {
  const row = await admin.getPostFlags(id)
  if (!row) return null

  if (field === 'featured') {
    await admin.updatePostFlags(id, { featured: !row.featured })
    return { featured: !row.featured }
  }

  const next = row.status === 'published' ? 'draft' : 'published'
  await admin.updatePostFlags(id, {
    status: next,
    publishedAt: next === 'published' ? (row.publishedAt ?? new Date()) : null,
  })
  await invalidateOgImages()
  return { status: next }
}

export async function bulkPostAction(
  ids: number[],
  action: 'delete' | 'publish' | 'draft' | 'feature' | 'unfeature',
) {
  if (action === 'delete') {
    await admin.deletePosts(ids)
  } else if (action === 'publish' || action === 'draft') {
    await admin.setPostsStatus(ids, action === 'publish' ? 'published' : 'draft')
  } else {
    await admin.setPostsFeatured(ids, action === 'feature')
  }
  await invalidateOgImages()
}
