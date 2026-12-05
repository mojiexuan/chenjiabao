import { z } from 'zod'

import { togglePostField } from '~~/server/modules/posts/posts.service'

const schema = z.object({ field: z.enum(['status', 'featured']) })

/** 列表页的快捷开关：发布/草稿、精选/取消 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const { field } = await validateBody(event, schema)

  const result = await togglePostField(id, field)
  if (!result) throw createError({ statusCode: 404, statusMessage: '文章不存在' })

  return { ok: true, ...result }
})
