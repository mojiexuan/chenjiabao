import { and, count, desc, eq, ilike, inArray, isNull, notInArray, or, sql } from 'drizzle-orm'

import { db } from '../db'
import {
  albums,
  categories,
  comments,
  friendLinks,
  photos,
  postCovers,
  posts,
  postsToTags,
  projects,
  socialLinks,
  tags,
  videos,
} from '../db/schema'

const POST_SELECTION = {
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
 * 只判 `status = 'published'` 是不够的 —— 后台的「发布时间（可定时）」允许填未来时间，
 * 漏掉时间比对的话定时发布就是个假功能：文章会立刻出现在列表、详情页、
 * sitemap 和 RSS 里。所有公开查询都必须用这个，别再手写 `eq(posts.status, 'published')`。
 *
 * `publishedAt IS NULL` 也算不可见 —— 已发布但没有时间戳属于数据异常，
 * 宁可不显示也不要让它以「最旧」的身份排在列表末尾。
 */
export function livePostFilter() {
  return and(eq(posts.status, 'published'), sql`${posts.publishedAt} <= NOW()`)!
}

export type PostListItem = Awaited<ReturnType<typeof getPosts>>['items'][number]

export async function getPosts(opts: {
  page?: number
  perPage?: number
  categorySlug?: string
  tagSlug?: string
  q?: string
  featuredOnly?: boolean
} = {}) {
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

  const [items, totalRow] = await Promise.all([
    db
      .select(POST_SELECTION)
      .from(posts)
      .leftJoin(categories, eq(posts.categoryId, categories.id))
      .where(where)
      .orderBy(desc(posts.publishedAt))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db
      .select({ value: count() })
      .from(posts)
      .leftJoin(categories, eq(posts.categoryId, categories.id))
      .where(where),
  ])

  const total = totalRow[0]?.value ?? 0
  return { items, total, page, perPage, totalPages: Math.ceil(total / perPage) }
}

/**
 * 只取 id，用于「按 slug 校验文章可见后再做别的事」。
 * 评论分页接口用它 —— 不该为了拿一个 id 把正文和封面都查出来。
 */
export async function getPostIdBySlug(slug: string) {
  const [row] = await db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.slug, slug), livePostFilter()))
    .limit(1)
  return row ?? null
}

/**
 * 详情页要的字段。显式列出来而不是 select()：
 * status / createdAt 前端用不上，categoryId 只在服务端拿去查相关文章。
 */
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

  /*
   * 横幅要的是「完整封面列表」，主封面排第一。
   * 前端不该关心「主封面存主表、其余存副表」这个存储细节，
   * 所以在这里拼好，组件直接拿 covers 用。
   */
  const covers = [
    ...(post.coverImage ? [{ url: post.coverImage, width: null, height: null }] : []),
    ...extraCovers,
  ]

  return { ...post, category: category[0] ?? null, tags: postTags, covers }
}

/** sitemap 专用：不分页、只要 slug 和更新时间（getPosts 有 100 条上限，会把站点地图截断） */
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
): Promise<PostListItem[]> {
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

export async function getAdjacentPosts(publishedAt: Date | null) {
  if (!publishedAt) return { prev: null, next: null }
  const [prev, next] = await Promise.all([
    db
      .select({ slug: posts.slug, title: posts.title })
      .from(posts)
      .where(
        and(livePostFilter(), sql`${posts.publishedAt} < ${publishedAt.toISOString()}`),
      )
      .orderBy(desc(posts.publishedAt))
      .limit(1),
    db
      .select({ slug: posts.slug, title: posts.title })
      .from(posts)
      .where(
        and(livePostFilter(), sql`${posts.publishedAt} > ${publishedAt.toISOString()}`),
      )
      .orderBy(posts.publishedAt)
      .limit(1),
  ])
  return { prev: prev[0] ?? null, next: next[0] ?? null }
}

/* ------------------------------ 分类 / 标签 ------------------------------ */

export async function getCategoriesWithCount() {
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

/**
 * 计数口径和分类一致：只数对外可见的文章。
 * 之前直接 count(postsToTags.postId)，草稿和定时文章也算进去了，
 * 标签云上写着 3 篇、点进去只有 1 篇。
 */
export async function getTagsWithCount() {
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

/* --------------------------------- 视频 --------------------------------- */

export async function getVideos() {
  return db
    .select({
      id: videos.id,
      slug: videos.slug,
      title: videos.title,
      description: videos.description,
      provider: videos.provider,
      videoUrl: videos.videoUrl,
      thumbnail: videos.thumbnail,
      duration: videos.duration,
      publishedAt: videos.publishedAt,
    })
    .from(videos)
    .where(eq(videos.visible, true))
    .orderBy(videos.order, desc(videos.publishedAt))
}

/* ------------------------------ 相册 / 图片 ------------------------------ */

export async function getAlbums() {
  return db
    .select({
      id: albums.id,
      slug: albums.slug,
      title: albums.title,
      description: albums.description,
      coverImage: albums.coverImage,
      photoCount: count(photos.id),
    })
    .from(albums)
    .leftJoin(photos, eq(photos.albumId, albums.id))
    .where(eq(albums.visible, true))
    .groupBy(albums.id)
    .orderBy(albums.order, desc(albums.createdAt))
}

/**
 * 照片墙和灯箱用到的字段。blurDataUrl 是一段 base64，几十张照片能多出上百 KB，
 * 前端目前没用它，就不往外送。
 */
const PHOTO_SELECTION = {
  id: photos.id,
  url: photos.url,
  width: photos.width,
  height: photos.height,
  caption: photos.caption,
  location: photos.location,
  takenAt: photos.takenAt,
}

export async function getAlbumBySlug(slug: string) {
  const [album] = await db
    .select({
      id: albums.id,
      slug: albums.slug,
      title: albums.title,
      description: albums.description,
      coverImage: albums.coverImage,
    })
    .from(albums)
    .where(and(eq(albums.slug, slug), eq(albums.visible, true)))
    .limit(1)
  if (!album) return null
  const list = await db
    .select(PHOTO_SELECTION)
    .from(photos)
    .where(eq(photos.albumId, album.id))
    .orderBy(photos.order, desc(photos.takenAt))
  return { ...album, photos: list }
}

/** 影像页的「全部照片」。和 getSiteStats 同一口径：隐藏相册里的照片不出现 */
export async function getAllPhotos(limit = 48) {
  return db
    .select(PHOTO_SELECTION)
    .from(photos)
    .innerJoin(albums, eq(albums.id, photos.albumId))
    .where(eq(albums.visible, true))
    .orderBy(desc(photos.takenAt), desc(photos.id))
    .limit(limit)
}

/* ------------------------------ 友链 / 社交 ------------------------------ */

/** contactEmail 是申请人留的联系方式，只给后台看，公开接口绝不能带出去 */
export async function getFriendLinks() {
  return db
    .select({
      id: friendLinks.id,
      name: friendLinks.name,
      url: friendLinks.url,
      avatar: friendLinks.avatar,
      description: friendLinks.description,
    })
    .from(friendLinks)
    .where(eq(friendLinks.status, 'approved'))
    .orderBy(friendLinks.order, friendLinks.id)
}

export async function getSocialLinks() {
  return db
    .select({
      id: socialLinks.id,
      platform: socialLinks.platform,
      label: socialLinks.label,
      url: socialLinks.url,
      icon: socialLinks.icon,
    })
    .from(socialLinks)
    .where(eq(socialLinks.visible, true))
    .orderBy(socialLinks.order, socialLinks.id)
}

/* --------------------------------- 项目 --------------------------------- */

/** 前台项目页：精选的排前面，其余按后台排序、年份倒序。首页只取精选的前几个 */
export async function getProjects(opts: { featuredOnly?: boolean; limit?: number } = {}) {
  const where = opts.featuredOnly
    ? and(eq(projects.visible, true), eq(projects.featured, true))
    : eq(projects.visible, true)
  return db
    .select({
      id: projects.id,
      name: projects.name,
      description: projects.description,
      url: projects.url,
      repoUrl: projects.repoUrl,
      coverImage: projects.coverImage,
      techStack: projects.techStack,
      year: projects.year,
      featured: projects.featured,
    })
    .from(projects)
    .where(where)
    .orderBy(desc(projects.featured), projects.order, desc(projects.year), desc(projects.id))
    .limit(Math.min(100, opts.limit ?? 100))
}

export type ProjectItem = Awaited<ReturnType<typeof getProjects>>[number]

/* --------------------------------- 评论 --------------------------------- */

const COMMENT_SELECTION = {
  id: comments.id,
  parentId: comments.parentId,
  authorName: comments.authorName,
  authorWebsite: comments.authorWebsite,
  content: comments.content,
  isAuthor: comments.isAuthor,
  createdAt: comments.createdAt,
  authorEmail: comments.authorEmail,
}

/** 邮箱只用于生成头像配色，不外泄 */
function stripEmail<T extends { authorEmail: string }>({ authorEmail, ...rest }: T) {
  return { ...rest, emailHash: hashForAvatar(authorEmail) }
}

/**
 * 给定一批顶层评论 id，递归取出它们下面的所有后代 id。
 *
 * 用 SQL 递归 CTE 而不是「取回全部评论再在 JS 里筛」——
 * 后者在评论量大的文章上会把分页的意义抵消掉（每页都要拉全表）。
 *
 * rootIds 是刚从库里查出来的整数主键，不是用户输入，拼进 SQL 无注入风险；
 * 仍然过一遍 Number 断言防止将来有人把它接到别的来源上。
 */
function descendantIdsOf(postId: number, rootIds: number[]) {
  const ids = rootIds.map((id) => {
    if (!Number.isInteger(id)) throw new Error('rootIds 必须是整数')
    return id
  })

  return sql<number>`(
    WITH RECURSIVE tree AS (
      SELECT id FROM comments
        WHERE post_id = ${postId} AND parent_id IN (${sql.raw(ids.join(','))})
      UNION ALL
      SELECT c.id FROM comments c JOIN tree t ON c.parent_id = t.id
    )
    SELECT id FROM tree
  )`
}

/**
 * 按页取评论。
 *
 * **分页的是顶层评论**，每个顶层评论的全部回复一次性带回来 ——
 * 回复分页会让「展开更多回复」套在「加载更多评论」里，两层分页很难做对，
 * 而单条评论的回复通常只有几条。
 *
 * 为什么用两次查询而不是 join：一次 join 出来的行数是「顶层 × 回复」，
 * 分页 limit 会作用在合并后的行上，切出来的页大小不对。
 */
export async function getApprovedComments(
  postId: number,
  opts: { page?: number; perPage?: number } = {},
) {
  const page = Math.max(1, opts.page ?? 1)
  const perPage = Math.min(50, opts.perPage ?? 10)

  const base = and(eq(comments.postId, postId), eq(comments.status, 'approved'))

  // 顶层评论：新的在前，读者先看到最新讨论
  const [roots, totalRow, allRow] = await Promise.all([
    db
      .select(COMMENT_SELECTION)
      .from(comments)
      .where(and(base, isNull(comments.parentId)))
      .orderBy(desc(comments.createdAt))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db
      .select({ n: count() })
      .from(comments)
      .where(and(base, isNull(comments.parentId))),
    // 总数（含回复）给标题上的计数用
    db.select({ n: count() }).from(comments).where(base),
  ])

  const rootIds = roots.map((r) => r.id)

  /*
   * 取这些顶层评论下的**所有后代**，不限层数。
   * 前端只渲染两层，更深的会被拉平并显示「回复 @某人」——
   * 但数据必须完整取回，否则第三层往下的评论会凭空消失。
   */
  const descendants = rootIds.length
    ? await db
        .select(COMMENT_SELECTION)
        .from(comments)
        .where(and(base, inArray(comments.id, descendantIdsOf(postId, rootIds))))
        .orderBy(comments.createdAt)
    : []

  return {
    items: [...roots.map(stripEmail), ...descendants.map(stripEmail)],
    /** 顶层评论总数，决定还有没有下一页 */
    totalRoots: totalRow[0]?.n ?? 0,
    /** 含回复的总数，显示在标题上 */
    total: allRow[0]?.n ?? 0,
    page,
    perPage,
  }
}

function hashForAvatar(email: string): string {
  let h = 0
  const s = email.trim().toLowerCase()
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h).toString(16)
}

/* -------------------------------- 搜索 -------------------------------- */

/** 命令面板用的跨类型搜索，每类最多 perType 条，只查已发布 / 可见的内容 */
export async function searchContent(q: string, perType = 5) {
  const kw = `%${q}%`
  const [postRows, videoRows, albumRows] = await Promise.all([
    db
      .select({ slug: posts.slug, title: posts.title, excerpt: posts.excerpt })
      .from(posts)
      .where(and(livePostFilter(), or(ilike(posts.title, kw), ilike(posts.excerpt, kw))!))
      .orderBy(desc(posts.publishedAt))
      .limit(perType),
    db
      .select({ slug: videos.slug, title: videos.title })
      .from(videos)
      .where(and(eq(videos.visible, true), ilike(videos.title, kw)))
      .orderBy(desc(videos.publishedAt))
      .limit(perType),
    db
      .select({ slug: albums.slug, title: albums.title })
      .from(albums)
      .where(and(eq(albums.visible, true), ilike(albums.title, kw)))
      .limit(perType),
  ])
  return { posts: postRows, videos: videoRows, albums: albumRows }
}

/* ------------------------------ 个人中心 ------------------------------ */

/** 当前用户自己的评论，包含待审核的，带上所属文章的标题和状态 */
export async function getUserComments(userId: number, opts: { page: number; perPage: number }) {
  const { page, perPage } = opts
  const where = eq(comments.userId, userId)

  const [items, [tally]] = await Promise.all([
    db
      .select({
        id: comments.id,
        content: comments.content,
        status: comments.status,
        createdAt: comments.createdAt,
        postSlug: posts.slug,
        postTitle: posts.title,
        postStatus: posts.status,
      })
      .from(comments)
      .innerJoin(posts, eq(comments.postId, posts.id))
      .where(where)
      .orderBy(desc(comments.createdAt))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ n: count() }).from(comments).where(where),
  ])

  const total = Number(tally?.n ?? 0)
  return { items, page, perPage, total, totalPages: Math.max(1, Math.ceil(total / perPage)) }
}

/* --------------------------------- 统计 --------------------------------- */

/**
 * 首页的四个数字。
 *
 * 口径必须和前台各页面实际能看到的内容一致 —— 首页说 4 个视频、
 * 点进去只有 3 个，看起来就像坏了。所以这里的每一项都要带可见性过滤：
 * 隐藏的视频/相册不算，草稿和未到时间的文章的浏览量也不算。
 */
export async function getSiteStats() {
  const [p, v, ph, c] = await Promise.all([
    db.select({ n: count() }).from(posts).where(livePostFilter()),
    db.select({ n: count() }).from(videos).where(eq(videos.visible, true)),
    // 照片本身没有 visible，跟着所属相册的可见性
    db
      .select({ n: count() })
      .from(photos)
      .innerJoin(albums, eq(albums.id, photos.albumId))
      .where(eq(albums.visible, true)),
    db
      .select({ n: sql<string>`COALESCE(SUM(${posts.views}), 0)` })
      .from(posts)
      .where(livePostFilter()),
  ])
  return {
    posts: p[0]?.n ?? 0,
    videos: v[0]?.n ?? 0,
    photos: ph[0]?.n ?? 0,
    views: Number(c[0]?.n ?? 0),
  }
}

/**
 * OG 图要的文章元信息。只认已上线的文章 ——
 * 草稿和不存在的文章都不给图，避免通过 OG 接口探测未发布内容。
 */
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
