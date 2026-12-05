import { z } from 'zod'

import { updatePhotoMeta } from '~~/server/modules/media/media.service'

const schema = z.object({
  caption: z.string().trim().max(300).optional(),
  location: z.string().trim().max(120).optional(),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const body = await validateBody(event, schema)
  await updatePhotoMeta(id, body)

  return { ok: true }
})
