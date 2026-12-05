import type { UserRole } from '../enums/user'
import type { TrendPoint } from './trend'

/** 首页四个数字。口径和前台各页面实际能看到的内容一致。 */
export type SiteStats = {
  posts: number
  videos: number
  photos: number
  views: number
}

/** 后台仪表盘的一次性聚合数据。 */
export type DashboardData = {
  posts: { published: number; draft: number }
  comments: { pending: number; approved: number; spam: number }
  links: { pending: number; approved: number }
  videos: number
  photos: number
  albums: number
  media: number
  views: number
  users: { total: number; admin: number }
  trends: {
    posts: TrendPoint[]
    comments: TrendPoint[]
    users: TrendPoint[]
    weeklyPosts: number
    weeklyComments: number
    weeklyUsers: number
  }
  topPosts: { id: number; title: string; slug: string; views: number }[]
  recent: {
    id: number
    title: string
    slug: string
    status: 'draft' | 'published'
    updatedAt: string | Date
  }[]
  recentUsers: {
    id: number
    email: string
    name: string
    avatar: string | null
    role: UserRole
    createdAt: string | Date
    lastLoginAt: string | Date | null
  }[]
}
