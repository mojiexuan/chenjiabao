import { eq } from 'drizzle-orm'

import type { AdminFriendLinkRow, FriendLinkPublic } from '#shared/types/link'

import { db } from '../../db'
import { friendLinks } from '../../db/schema'
import type { NewFriendLink } from './links.types'

/** contactEmail 是申请人留的联系方式，只给后台看，公开接口绝不能带出去 */
export async function getFriendLinks(): Promise<FriendLinkPublic[]> {
  return db
    .select({
      id: friendLinks.id,
      name: friendLinks.name,
      url: friendLinks.url,
      avatar: friendLinks.avatar,
      description: friendLinks.description,
    })
    .from(friendLinks)
    .where(eq(friendLinks.status, 'approved'))
    .orderBy(friendLinks.order, friendLinks.id)
}

export async function getAdminFriendLinks(): Promise<AdminFriendLinkRow[]> {
  return db.select().from(friendLinks).orderBy(friendLinks.status, friendLinks.order)
}

/** 访客申请和后台添加都走这里，审核状态由 service 传进来。返回新行 id。 */
export async function insertFriendLink(values: NewFriendLink) {
  const [row] = await db.insert(friendLinks).values(values).returning({ id: friendLinks.id })
  return row!.id
}

export async function setFriendLinkStatus(id: number, status: NewFriendLink['status']) {
  await db.update(friendLinks).set({ status }).where(eq(friendLinks.id, id))
}

export async function deleteFriendLink(id: number) {
  await db.delete(friendLinks).where(eq(friendLinks.id, id))
}
