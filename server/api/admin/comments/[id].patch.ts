import { z } from 'zod'

import { setCommentStatus } from '~~/server/modules/comments/comments.service'

const schema = z.object({ status: z.enum(['pending', 'approved', 'spam']) })

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const { status } = await validateBody(event, schema)
  await setCommentStatus(id, status)
  return { ok: true, status }
})
