import { createCategory } from '~~/server/modules/taxonomy/taxonomy.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, categoryInputSchema)

  const slug = input.slug?.trim() ? slugify(input.slug) : slugify(input.name)

  try {
    const id = await createCategory(input, slug)
    return { ok: true, id }
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw createError({ statusCode: 409, statusMessage: `slug「${slug}」已被占用，换一个` })
    }
    throw err
  }
})
