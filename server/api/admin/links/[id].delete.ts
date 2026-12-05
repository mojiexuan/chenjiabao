import { deleteFriendLink } from '~~/server/modules/links/links.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  await deleteFriendLink(id)
  return { ok: true }
})
