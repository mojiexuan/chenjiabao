import { getSocialLinks } from '~~/server/modules/socials/socials.repository'

export default defineEventHandler(async () => {
  return getSocialLinks()
})
