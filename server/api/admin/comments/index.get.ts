import { z } from 'zod'

import { listAdminComments } from '~~/server/modules/comments/comments.service'

const querySchema = z.object({
  status: z.enum(['pending', 'approved', 'spam']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(200).default(50),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminComments(validateQuery(event, querySchema))
})
