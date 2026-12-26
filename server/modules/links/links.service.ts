import type { z } from 'zod'

import type { LinkStatus } from '#shared/enums/link'
import type { linkApplySchema } from '#shared/schemas/account'
import type { friendLinkInputSchema } from '#shared/schemas/content'

import {
  deleteFriendLink as deleteFriendLinkInDb,
  getAdminFriendLinks,
  getFriendLinks,
  insertFriendLink,
  setFriendLinkStatus as setFriendLinkStatusInDb,
} from './links.repository'
import type { AdminFriendLinkRow, FriendLinkPublic } from './links.vo'

export function listFriendLinks(): Promise<FriendLinkPublic[]> {
  return getFriendLinks()
}

export function listAdminFriendLinks(): Promise<AdminFriendLinkRow[]> {
  return getAdminFriendLinks()
}

type FriendLinkApplicationInput = z.infer<typeof linkApplySchema>
type FriendLinkInput = z.infer<typeof friendLinkInputSchema>

/** 访客申请：一律进待审核队列，联系方式只落库不外发。 */
export async function submitFriendLinkApplication(input: FriendLinkApplicationInput) {
  await insertFriendLink({
    name: input.name,
    url: input.url,
    avatar: input.avatar || null,
    description: input.description,
    contactEmail: input.contactEmail,
    status: 'pending',
  })
}

/** 站长手动添加的友链直接通过审核 */
export async function createFriendLink(input: FriendLinkInput) {
  return insertFriendLink({
    name: input.name,
    url: input.url,
    avatar: input.avatar || null,
    description: input.description || null,
    order: input.order,
    status: 'approved',
  })
}

export async function setFriendLinkStatus(id: number, status: LinkStatus) {
  await setFriendLinkStatusInDb(id, status)
}

export async function deleteFriendLink(id: number) {
  await deleteFriendLinkInDb(id)
}
