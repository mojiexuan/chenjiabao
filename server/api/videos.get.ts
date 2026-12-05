import { getVideos } from '~~/server/modules/videos/videos.repository'

export default defineEventHandler(async () => {
  return getVideos()
})
