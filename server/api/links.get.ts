import { getFriendLinks } from '~~/server/modules/links/links.repository'

export default defineEventHandler(async () => {
  return getFriendLinks()
})
