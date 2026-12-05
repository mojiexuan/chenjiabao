import { createSocialLink } from '~~/server/modules/socials/socials.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, socialInputSchema)

  const id = await createSocialLink(input)
  return { ok: true, id }
})
