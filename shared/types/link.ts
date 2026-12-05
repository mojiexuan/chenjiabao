import type { LinkStatus } from '../enums/link'

/** 公开友链。contactEmail 是申请人联系方式，只给后台看。 */
export type FriendLinkPublic = {
  id: number
  name: string
  url: string
  avatar: string | null
  description: string | null
}

/** 后台友链行：完整字段，审核/编辑都要用。 */
export type AdminFriendLinkRow = {
  id: number
  name: string
  url: string
  avatar: string | null
  description: string | null
  contactEmail: string | null
  status: LinkStatus
  order: number
  createdAt: string | Date
}
