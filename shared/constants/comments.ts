import type { CommentStatus } from '../enums/comment'

export const COMMENT_TABS: { key: CommentStatus | undefined; label: string }[] = [
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'spam', label: '垃圾' },
  { key: undefined, label: '全部' },
]

export const COMMENT_STATUS_CLASS = {
  pending: 'status-wait',
  approved: 'status-ok',
  spam: 'status-bad',
} as const

export const COMMENT_STATUS_LABELS = {
  pending: '待审核',
  approved: '已通过',
  spam: '垃圾',
} as const
