export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, postInputSchema)

  const slug = await uniquePostSlug(
    input.slug?.trim() ? slugify(input.slug) : slugify(input.title),
  )
  const tagIds = await resolveTags(input.tagNames)

  const created = await createPost(input, slug, tagIds)

  return { ok: true, id: created.id, slug: created.slug }
})
