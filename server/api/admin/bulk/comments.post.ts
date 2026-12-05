import { z } from 'zod'

import { bulkCommentAction } from '~~/server/modules/comments/comments.service'

const schema = z.object({
  ids: idListSchema,
  action: z.enum(['delete', 'approve', 'spam', 'pending'], { message: '不支持这个操作' }),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const { ids, action } = await validateBody(event, schema)

  await bulkCommentAction(ids, action)

  return { ok: true, affected: ids.length }
})
