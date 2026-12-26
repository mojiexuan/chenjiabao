import { createPost } from '~~/server/modules/posts/posts.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, postInputSchema)
  const { id, slug } = await createPost(input)
  return { ok: true, id, slug }
})
