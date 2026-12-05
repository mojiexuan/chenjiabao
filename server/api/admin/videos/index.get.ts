import { getAdminVideos } from '~~/server/modules/videos/videos.repository'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return getAdminVideos()
})
