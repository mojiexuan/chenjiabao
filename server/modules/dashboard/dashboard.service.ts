import type { DashboardData, SiteStats } from '#shared/types/dashboard'
import type { TrendPoint } from '#shared/types/trend'

import {
  getCommentStatusCounts,
  getContentCounts,
  getDailyTrend,
  getLinkStatusCounts,
  getPostStatusCounts,
  getRecentPosts,
  getRecentUsers,
  getSiteStatsCounts,
  getTopPosts,
} from './dashboard.repository'
import type { StatusCount } from './dashboard.repository'

const sum7 = (trend: TrendPoint[]) => trend.slice(-7).reduce((acc, p) => acc + Number(p.value), 0)

const pick = (rows: StatusCount[], status: string) =>
  rows.find((row) => row.status === status)?.n ?? 0

/** 首页四个数字。 */
export async function getSiteStats(): Promise<SiteStats> {
  return getSiteStatsCounts()
}

/** 后台仪表盘：归档计数、趋势、最近内容一次取齐。 */
export async function getDashboardData(): Promise<DashboardData> {
  const [postStats, commentStats, linkStats, content] = await Promise.all([
    getPostStatusCounts(),
    getCommentStatusCounts(),
    getLinkStatusCounts(),
    getContentCounts(),
  ])

  const [postTrend, commentTrend, userTrend] = await Promise.all([
    getDailyTrend('posts'),
    getDailyTrend('comments'),
    getDailyTrend('users'),
  ])

  const [recent, topPosts, recentUsers] = await Promise.all([
    getRecentPosts(),
    getTopPosts(),
    getRecentUsers(),
  ])

  return {
    posts: { published: pick(postStats, 'published'), draft: pick(postStats, 'draft') },
    comments: {
      pending: pick(commentStats, 'pending'),
      approved: pick(commentStats, 'approved'),
      spam: pick(commentStats, 'spam'),
    },
    links: { pending: pick(linkStats, 'pending'), approved: pick(linkStats, 'approved') },
    videos: content.videos,
    photos: content.photos,
    albums: content.albums,
    media: content.media,
    views: content.views,
    users: { total: content.users, admin: content.admins },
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
