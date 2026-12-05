import { deletePhoto } from '~~/server/modules/media/media.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  await deletePhoto(id)
  return { ok: true }
})
