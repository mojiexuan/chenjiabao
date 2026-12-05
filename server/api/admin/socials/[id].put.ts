import { updateSocialLink } from '~~/server/modules/socials/socials.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const input = await validateBody(event, socialInputSchema)
  await updateSocialLink(id, input)
  return { ok: true }
})
