import { getAdminFriendLinks } from '~~/server/modules/links/links.repository'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return getAdminFriendLinks()
})
