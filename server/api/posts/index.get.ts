import { z } from 'zod'

import { getPosts } from '~~/server/modules/posts/posts.repository'

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(10),
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(191).optional(),
  tag: z.string().trim().max(191).optional(),
  featured: z.coerce.boolean().optional(),
})

export default defineEventHandler(async (event) => {
  const q = validateQuery(event, querySchema)

  return getPosts({
    page: q.page,
    perPage: q.perPage,
    q: q.q,
    categorySlug: q.category,
    tagSlug: q.tag,
    featuredOnly: q.featured,
  })
})
