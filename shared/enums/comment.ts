export const COMMENT_STATUSES = ['pending', 'approved', 'spam'] as const

export type CommentStatus = (typeof COMMENT_STATUSES)[number]
