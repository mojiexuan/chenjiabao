import { updatePost } from '~~/server/modules/posts/posts.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = requireIdParam(event, 'id')
  const input = await validateBody(event, postInputSchema)

  const result = await updatePost(id, input)
  if (!result) throw createError({ statusCode: 404, statusMessage: '文章不存在' })
  return { ok: true, ...result }
})
