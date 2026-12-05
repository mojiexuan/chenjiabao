import { getAlbumBySlug } from '~~/server/modules/media/media.repository'

export default defineEventHandler(async (event) => {
  const slug = requireStringParam(event, 'slug')

  const album = await getAlbumBySlug(slug)
  if (!album) throw createError({ statusCode: 404, statusMessage: '相册不存在' })
  return album
})
