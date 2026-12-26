import { listAdminFriendLinks } from '~~/server/modules/links/links.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminFriendLinks()
})
