import { createFriendLink } from '~~/server/modules/links/links.service'

/** 站长手动添加的友链直接通过审核 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, friendLinkInputSchema)

  const id = await createFriendLink(input)

  return { ok: true, id }
})
