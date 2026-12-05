import { createAlbum } from '~~/server/modules/media/media.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, albumInputSchema)

  const slug = input.slug?.trim() ? slugify(input.slug) : slugify(input.title)

  try {
    const id = await createAlbum(input, slug)
    return { ok: true, id }
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw createError({ statusCode: 409, statusMessage: `slug「${slug}」已被占用，换一个` })
    }
    throw err
  }
})
