import { z } from 'zod'

import { listAdminUsers } from '~~/server/modules/users/users.service'

const querySchema = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminUsers(validateQuery(event, querySchema))
})
