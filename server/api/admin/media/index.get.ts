import { z } from 'zod'

import { listAdminMedia } from '~~/server/modules/media/media.service'

const querySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(200).default(120),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminMedia(validateQuery(event, querySchema))
})
