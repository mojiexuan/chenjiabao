import { z } from 'zod'

import { getPosts } from '~~/server/modules/posts/posts.repository'

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(10),
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(191).optional(),
  tag: z.string().trim().max(191).optional(),
  featured: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
})

export default defineEventHandler(async (event) => {
  const q = validateQuery(event, querySchema)

  if (q.q) {
    const ipHash = clientIpHash(event)
    if (!(await checkRateLimit(`posts-search:${ipHash}`, 30, 60_000))) {
      throw createError({ statusCode: 429, statusMessage: '搜索太频繁了，稍后再试' })
    }
  }

  return getPosts({
    page: q.page,
    perPage: q.perPage,
    q: q.q,
    categorySlug: q.category,
    tagSlug: q.tag,
    featuredOnly: q.featured,
  })
})
