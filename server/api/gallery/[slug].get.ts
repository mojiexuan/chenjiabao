import { getAlbum } from '~~/server/modules/media/media.service'

export default defineEventHandler(async (event) => {
  const slug = requireStringParam(event, 'slug')

  const album = await getAlbum(slug)
  if (!album) throw createError({ statusCode: 404, statusMessage: '相册不存在' })
  return album
})
