import { z } from 'zod'

import { getUserComments } from '~~/server/modules/comments/comments.repository'

const query = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(10),
})

/** 只返回当前用户自己的评论，包含待审核的 */
export default defineEventHandler(async (event) => {
  const user = requireUser(event)
  return getUserComments(user.id, validateQuery(event, query))
})
