import { z } from 'zod'

import { getAdminMedia } from '~~/server/modules/media/media.repository'

const querySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(200).default(120),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const { page, limit } = validateQuery(event, querySchema)
  return getAdminMedia({ limit, offset: (page - 1) * limit })
})
