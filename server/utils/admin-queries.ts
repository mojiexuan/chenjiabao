import { and, count, desc, eq, gte, ilike, inArray, or, sql } from 'drizzle-orm'

import type { ProjectInput } from '#shared/schemas/content'

import { db } from '../db'
import {
  albums,
  categories,
  comments,
  friendLinks,
  media,
  photos,
  postCovers,
  posts,
  postsToTags,
  projects,
  socialLinks,
  tags,
  users,
  videos,
} from '../db/schema'

/** 站点面向国内，按东八区切天。容器跑 UTC 时不这么做会把「今天」劈成两半 */
const TZ = sql.raw(`'Asia/Shanghai'`)

export type TrendPoint = { label: string; value: number }

type TrendTable = 'posts' | 'comments' | 'users'

/**
 * 最近 N 天每日新增，空缺的日子由 generate_series 在库里补零。
 *
 * 补零特意放在 SQL 而不是 JS：日期键由 to_char 统一产出，天然对齐。
 * 若在 JS 里生成键，服务端时区与 TZ 不一致就会整体错位一天。
 */
async function dailyTrend(table: TrendTable, days = 14): Promise<TrendPoint[]> {
  const n = sql.raw(String(Math.max(2, Math.min(90, Math.floor(days)))))
  const res = await db.execute<TrendPoint>(sql`
    SELECT to_char(d.day, 'MM-DD') AS label, COALESCE(c.n, 0)::int AS value
    FROM generate_series(
      (now() AT TIME ZONE ${TZ})::date - (${n} - 1) * INTERVAL '1 day',
      (now() AT TIME ZONE ${TZ})::date,
      INTERVAL '1 day'
    ) AS d(day)
    LEFT JOIN (
      SELECT date_trunc('day', created_at AT TIME ZONE ${TZ}) AS day, COUNT(*)::int AS n
      FROM ${sql.raw(table)}
      WHERE created_at >= now() - ${n} * INTERVAL '1 day'
      GROUP BY 1
    ) c ON c.day = d.day
    ORDER BY d.day
  `)
  return res.rows ?? []
}

const sum7 = (t: TrendPoint[]) => t.slice(-7).reduce((acc, p) => acc + Number(p.value), 0)

export async function getDashboardData() {
  const [postStats, commentStats, linkStats] = await Promise.all([
    db.select({ status: posts.status, n: count() }).from(posts).groupBy(posts.status),
    db.select({ status: comments.status, n: count() }).from(comments).groupBy(comments.status),
    db
      .select({ status: friendLinks.status, n: count() })
      .from(friendLinks)
      .groupBy(friendLinks.status),
  ])

  const [videoN, photoN, albumN, mediaN, viewSum, userN, adminN] = await Promise.all([
    db.select({ n: count() }).from(videos),
    db.select({ n: count() }).from(photos),
    db.select({ n: count() }).from(albums),
    db.select({ n: count() }).from(media),
    db.select({ n: sql<string>`COALESCE(SUM(${posts.views}), 0)` }).from(posts),
    db.select({ n: count() }).from(users),
    db.select({ n: count() }).from(users).where(eq(users.role, 'super_admin')),
  ])

  const [postTrend, commentTrend, userTrend] = await Promise.all([
    dailyTrend('posts'),
    dailyTrend('comments'),
    dailyTrend('users'),
  ])

  const [recent, topPosts, recentUsers] = await Promise.all([
    db
      .select({
        id: posts.id,
        title: posts.title,
        slug: posts.slug,
        status: posts.status,
        updatedAt: posts.updatedAt,
      })
      .from(posts)
      .orderBy(desc(posts.updatedAt))
      .limit(6),
    db
      .select({ id: posts.id, title: posts.title, slug: posts.slug, views: posts.views })
      .from(posts)
      .where(eq(posts.status, 'published'))
      .orderBy(desc(posts.views))
      .limit(5),
    db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        avatar: users.avatar,
        role: users.role,
        createdAt: users.createdAt,
        lastLoginAt: users.lastLoginAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(5),
  ])

  const pick = <T extends { status: string; n: number }>(rows: T[], s: string) =>
    rows.find((r) => r.status === s)?.n ?? 0

  return {
    posts: { published: pick(postStats, 'published'), draft: pick(postStats, 'draft') },
    comments: {
      pending: pick(commentStats, 'pending'),
      approved: pick(commentStats, 'approved'),
      spam: pick(commentStats, 'spam'),
    },
    links: { pending: pick(linkStats, 'pending'), approved: pick(linkStats, 'approved') },
    videos: videoN[0]?.n ?? 0,
    photos: photoN[0]?.n ?? 0,
    albums: albumN[0]?.n ?? 0,
    media: mediaN[0]?.n ?? 0,
    views: Number(viewSum[0]?.n ?? 0),
    users: { total: userN[0]?.n ?? 0, admin: adminN[0]?.n ?? 0 },
    trends: {
      posts: postTrend,
      comments: commentTrend,
      users: userTrend,
      weeklyPosts: sum7(postTrend),
      weeklyComments: sum7(commentTrend),
      weeklyUsers: sum7(userTrend),
    },
    topPosts,
    recent,
    recentUsers,
  }
}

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

/** 完整字段 + 文章数，后台编辑需要真实的 order/createdAt */
export async function getAdminCategories() {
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

export async function getAdminTags() {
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

export async function getAdminComments(opts?: {
  status?: 'pending' | 'approved' | 'spam'
  search?: string
  limit?: number
  offset?: number
}) {
  const { status, search, limit = 50, offset = 0 } = opts ?? {}

  const where = and(
    status ? eq(comments.status, status) : undefined,
    search
      ? or(
          ilike(comments.authorName, `%${search}%`),
          ilike(comments.authorEmail, `%${search}%`),
          ilike(comments.content, `%${search}%`),
        )
      : undefined,
  )

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: comments.id,
        postId: comments.postId,
        postTitle: posts.title,
        postSlug: posts.slug,
        authorName: comments.authorName,
        authorEmail: comments.authorEmail,
        authorWebsite: comments.authorWebsite,
        content: comments.content,
        status: comments.status,
        isAuthor: comments.isAuthor,
        createdAt: comments.createdAt,
      })
      .from(comments)
      .leftJoin(posts, eq(comments.postId, posts.id))
      .where(where)
      .orderBy(desc(comments.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ n: count() }).from(comments).where(where),
  ])

  return { items, total: totalRows[0]?.n ?? 0 }
}

export async function getAdminUsers(opts?: { search?: string; limit?: number; offset?: number }) {
  const { search, limit = 20, offset = 0 } = opts ?? {}

  const where = search
    ? or(ilike(users.name, `%${search}%`), ilike(users.email, `%${search}%`))
    : undefined

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        avatar: users.avatar,
        bio: users.bio,
        role: users.role,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        commentCount: count(comments.id),
      })
      .from(users)
      .leftJoin(comments, eq(comments.userId, users.id))
      .where(where)
      .groupBy(users.id)
      .orderBy(desc(users.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ n: count() }).from(users).where(where),
  ])

  return { items, total: totalRows[0]?.n ?? 0 }
}

export async function getAdminVideos() {
  return db.select().from(videos).orderBy(videos.order, desc(videos.createdAt))
}

export async function getAdminAlbums() {
  return db
    .select({
      id: albums.id,
      slug: albums.slug,
      title: albums.title,
      description: albums.description,
      coverImage: albums.coverImage,
      visible: albums.visible,
      order: albums.order,
      photoCount: count(photos.id),
    })
    .from(albums)
    .leftJoin(photos, eq(photos.albumId, albums.id))
    .groupBy(albums.id)
    .orderBy(albums.order, desc(albums.createdAt))
}

export async function getAdminAlbum(id: number) {
  const [album] = await db.select().from(albums).where(eq(albums.id, id)).limit(1)
  if (!album) return null
  const list = await db
    .select()
    .from(photos)
    .where(eq(photos.albumId, id))
    .orderBy(photos.order, desc(photos.id))
  return { ...album, photos: list }
}

export async function getAdminFriendLinks() {
  return db.select().from(friendLinks).orderBy(friendLinks.status, friendLinks.order)
}

export async function getAdminSocialLinks() {
  return db.select().from(socialLinks).orderBy(socialLinks.order, socialLinks.id)
}

export async function getAdminProjects() {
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
      visible: projects.visible,
      order: projects.order,
    })
    .from(projects)
    .orderBy(projects.order, desc(projects.year), desc(projects.id))
}

/**
 * 写入时把空串收成 null：表单里「没填」是空串，库里「没有」是 null，
 * 前台判断 v-if 只认一种就够了。
 */
function projectValues(input: ProjectInput) {
  return {
    ...input,
    description: input.description || null,
    repoUrl: input.repoUrl || null,
    coverImage: input.coverImage || null,
    techStack: input.techStack || null,
    year: input.year ?? null,
  }
}

export async function createProject(input: ProjectInput) {
  const [row] = await db.insert(projects).values(projectValues(input)).returning({ id: projects.id })
  return row!.id
}

/** 返回是否命中，命不中由接口层报 404 */
export async function updateProject(id: number, input: ProjectInput) {
  const rows = await db
    .update(projects)
    .set(projectValues(input))
    .where(eq(projects.id, id))
    .returning({ id: projects.id })
  return rows.length > 0
}

export async function deleteProject(id: number) {
  const rows = await db.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id })
  return rows.length > 0
}

export async function getAdminMedia(opts?: { limit?: number; offset?: number }) {
  const { limit = 120, offset = 0 } = opts ?? {}
  const [items, totalRows] = await Promise.all([
    db.select().from(media).orderBy(desc(media.createdAt)).limit(limit).offset(offset),
    db.select({ n: count() }).from(media),
  ])
  return { items, total: totalRows[0]?.n ?? 0 }
}
