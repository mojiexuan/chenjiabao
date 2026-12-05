export const LINK_STATUSES = ['pending', 'approved', 'rejected'] as const

export type LinkStatus = (typeof LINK_STATUSES)[number]
