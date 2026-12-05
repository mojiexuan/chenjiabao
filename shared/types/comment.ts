import type { CommentStatus } from '../enums/comment'

/** 公开评论。邮箱只用于生成头像配色，原文不下发。 */
export type PublicComment = {
  id: number
  parentId: number | null
  authorName: string
  authorWebsite: string | null
  content: string
  isAuthor: boolean
  createdAt: string | Date
  emailHash: string
}

/** 某篇文章的公开评论分页。分页的是顶层评论，回复一次性带回。 */
export type CommentPage = {
  items: PublicComment[]
  /** 顶层评论总数，决定还有没有下一页 */
  totalRoots: number
  /** 含回复的总数，显示在标题上 */
  total: number
  page: number
  perPage: number
}

/** 后台评论行。 */
export type AdminCommentRow = {
  id: number
  postId: number
  postTitle: string | null
  postSlug: string | null
  authorName: string
  authorEmail: string
  authorWebsite: string | null
  content: string
  status: CommentStatus
  isAuthor: boolean
  createdAt: string | Date
}

export type AdminCommentList = {
  items: AdminCommentRow[]
  total: number
}

/** 个人中心的评论行：包含待审核的，带上所属文章标题与状态。 */
export type UserCommentRow = {
  id: number
  content: string
  status: CommentStatus
  createdAt: string | Date
  postSlug: string
  postTitle: string
  postStatus: 'draft' | 'published'
}

export type UserCommentPage = {
  items: UserCommentRow[]
  page: number
  perPage: number
  total: number
  totalPages: number
}

/** 评论目标：确认可见性与发通知只需要这三个字段。 */
export type CommentTarget = {
  id: number
  slug: string
  title: string
}
