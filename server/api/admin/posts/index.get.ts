import { z } from 'zod'

import { getAdminPosts } from '~~/server/modules/posts/posts.admin.repository'

const querySchema = z.object({
  status: z.enum(['draft', 'published']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const { status, search, page, limit } = validateQuery(event, querySchema)
  return getAdminPosts({ status, search, limit, offset: (page - 1) * limit })
})
