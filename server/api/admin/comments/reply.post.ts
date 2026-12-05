import { z } from 'zod'

import { createAuthorReply } from '~~/server/modules/comments/comments.service'

const schema = z.object({
  postId: z.coerce.number().int().positive(),
  parentId: z.coerce.number().int().positive(),
  content: z.string().trim().min(1, '内容不能为空').max(2000),
})

/** 站长自己回复，标记为作者且免审核 */
export default defineEventHandler(async (event) => {
  const user = requireAdmin(event)
  const body = await validateBody(event, schema)

  const created = await createAuthorReply({
    postId: body.postId,
    parentId: body.parentId,
    authorName: user.name ?? '作者',
    authorEmail: user.email ?? 'author@local',
    content: body.content,
  })
  if (!created) throw createError({ statusCode: 404, statusMessage: '父评论不存在' })

  return { ok: true }
})
