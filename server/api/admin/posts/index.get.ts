import { z } from 'zod'

import { listAdminPosts } from '~~/server/modules/posts/posts.service'

const querySchema = z.object({
  status: z.enum(['draft', 'published']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminPosts(validateQuery(event, querySchema))
})
