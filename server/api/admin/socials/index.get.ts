import { listAdminSocialLinks } from '~~/server/modules/socials/socials.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminSocialLinks()
})
