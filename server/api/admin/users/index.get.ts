import { z } from 'zod'

import { getAdminUsers } from '~~/server/modules/users/users.repository'

const querySchema = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const { search, page, limit } = validateQuery(event, querySchema)
  return getAdminUsers({ search, limit, offset: (page - 1) * limit })
})
