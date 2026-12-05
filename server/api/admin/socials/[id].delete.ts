import { deleteSocialLink } from '~~/server/modules/socials/socials.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  await deleteSocialLink(id)
  return { ok: true }
})
