import type { LinkStatus } from '#shared/enums/link'

/** 待写入的友链。后台添加和访客申请共用，status 由 service 决定。 */
export type NewFriendLink = {
  name: string
  url: string
  avatar?: string | null
  description?: string | null
  contactEmail?: string | null
  status: LinkStatus
  order?: number
}
