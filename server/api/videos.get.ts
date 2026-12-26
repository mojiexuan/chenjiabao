import { listVideos } from '~~/server/modules/videos/videos.service'

export default defineEventHandler(() => listVideos())
