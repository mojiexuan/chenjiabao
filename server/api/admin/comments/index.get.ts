import { z } from 'zod'

import { getAdminComments } from '~~/server/modules/comments/comments.admin.repository'

const querySchema = z.object({
  status: z.enum(['pending', 'approved', 'spam']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(200).default(50),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const { status, search, page, limit } = validateQuery(event, querySchema)
  return getAdminComments({ status, search, limit, offset: (page - 1) * limit })
})
