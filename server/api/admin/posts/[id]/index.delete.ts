import { deletePost } from '~~/server/modules/posts/posts.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const slug = await deletePost(id)
  if (slug === null) throw createError({ statusCode: 404, statusMessage: '文章不存在' })

  return { ok: true, slug }
})
