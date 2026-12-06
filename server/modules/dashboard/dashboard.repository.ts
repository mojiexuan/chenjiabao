import { count, desc, eq, sql } from 'drizzle-orm'

import type { TrendPoint } from '#shared/types/trend'

import { db } from '../../db'
import { albums, comments, friendLinks, media, photos, posts, users, videos } from '../../db/schema'
import { livePostFilter } from '../posts/posts.repository'

/** 站点面向国内，按东八区切天。容器跑 UTC 时不这么做会把「今天」劈成两半 */
const TZ = sql.raw(`'Asia/Shanghai'`)

type TrendTable = 'posts' | 'comments' | 'users'

export type StatusCount = { status: string; n: number }

export async function getPostStatusCounts(): Promise<StatusCount[]> {
  return db.select({ status: posts.status, n: count() }).from(posts).groupBy(posts.status)
}

export async function getCommentStatusCounts(): Promise<StatusCount[]> {
  return db
    .select({ status: comments.status, n: count() })
    .from(comments)
    .groupBy(comments.status)
}

export async function getLinkStatusCounts(): Promise<StatusCount[]> {
  return db
    .select({ status: friendLinks.status, n: count() })
    .from(friendLinks)
    .groupBy(friendLinks.status)
}

/** 后台内容总量（不套可见性过滤，后台要看真实家底）；用子查询一次取回 */
export async function getContentCounts() {
  const result = await db.execute<{
    videos: number
    photos: number
    albums: number
    media: number
    views: string
    users: number
    admins: number
  }>(sql`
    SELECT
      (SELECT count(*) FROM ${videos})::int AS videos,
      (SELECT count(*) FROM ${photos})::int AS photos,
      (SELECT count(*) FROM ${albums})::int AS albums,
      (SELECT count(*) FROM ${media})::int AS media,
      (SELECT COALESCE(SUM(${posts.views}), 0) FROM ${posts})::bigint AS views,
      (SELECT count(*) FROM ${users})::int AS users,
      (SELECT count(*) FROM ${users} WHERE role = 'super_admin')::int AS admins
  `)
  const row = result.rows[0]

  return {
    videos: row?.videos ?? 0,
    photos: row?.photos ?? 0,
    albums: row?.albums ?? 0,
    media: row?.media ?? 0,
    views: Number(row?.views ?? 0),
    users: row?.users ?? 0,
    admins: row?.admins ?? 0,
  }
}

/**
 * 最近 N 天每日新增，空缺的日子由 generate_series 在库里补零。
 *
 * 补零特意放在 SQL 而不是 JS：日期键由 to_char 统一产出，天然对齐。
 * 若在 JS 里生成键，服务端时区与 TZ 不一致就会整体错位一天。
 */
export async function getDailyTrend(table: TrendTable, days = 14): Promise<TrendPoint[]> {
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

export async function getRecentPosts(limit = 6) {
  return db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      status: posts.status,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .orderBy(desc(posts.updatedAt))
    .limit(limit)
}

export async function getTopPosts(limit = 5) {
  return db
    .select({ id: posts.id, title: posts.title, slug: posts.slug, views: posts.views })
    .from(posts)
    .where(livePostFilter())
    .orderBy(desc(posts.views))
    .limit(limit)
}

export async function getRecentUsers(limit = 5) {
  return db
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
    .limit(limit)
}

/**
 * 首页四个数字的原始计数。
 *
 * 口径必须和前台各页面实际能看到的内容一致 —— 首页说 4 个视频、
 * 点进去只有 3 个，看起来就像坏了。所以每一项都带可见性过滤：
 * 隐藏的视频/相册不算，草稿和未到时间的文章也不算。
 */
export async function getSiteStatsCounts() {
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
