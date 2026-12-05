import { getAdminSocialLinks } from '~~/server/modules/socials/socials.repository'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return getAdminSocialLinks()
})
