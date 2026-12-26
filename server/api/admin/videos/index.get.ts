import { listAdminVideos } from '~~/server/modules/videos/videos.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminVideos()
})
