import {
  getPostSlugState,
  uniquePostSlug,
  updatePost,
} from '~~/server/modules/posts/posts.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const input = await validateBody(event, postInputSchema)

  const current = await getPostSlugState(id)
  if (!current) throw createError({ statusCode: 404, statusMessage: '文章不存在' })

  const desired = input.slug?.trim() ? slugify(input.slug) : slugify(input.title)
  const slug = desired === current.slug ? current.slug : await uniquePostSlug(desired, id)

  await updatePost(id, input, slug, current.publishedAt)

  return { ok: true, slug, previousSlug: current.slug }
})
