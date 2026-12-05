import { getAdminPost } from '~~/server/modules/posts/posts.admin.repository'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const post = await getAdminPost(id)
  if (!post) throw createError({ statusCode: 404, statusMessage: '文章不存在' })
  return post
})
