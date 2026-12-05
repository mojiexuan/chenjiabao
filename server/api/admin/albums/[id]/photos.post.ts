import { z } from 'zod'

import { addAlbumPhotos, albumExists } from '~~/server/modules/media/media.service'

const schema = z.object({
  items: z.array(photoInputSchema).min(1).max(60),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const albumId = requireIdParam(event, 'id')

  if (!(await albumExists(albumId))) {
    throw createError({ statusCode: 404, statusMessage: '相册不存在' })
  }

  const { items } = await validateBody(event, schema)

  await addAlbumPhotos(albumId, items)

  return { ok: true, added: items.length }
})
