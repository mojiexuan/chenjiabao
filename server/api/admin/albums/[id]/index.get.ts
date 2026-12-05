import { getAdminAlbum } from '~~/server/modules/media/media.repository'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const album = await getAdminAlbum(id)
  if (!album) throw createError({ statusCode: 404, statusMessage: '相册不存在' })
  return album
})
