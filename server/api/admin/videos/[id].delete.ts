import { deleteVideo } from '~~/server/modules/videos/videos.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  await deleteVideo(id)
  return { ok: true }
})
