import { createVideo } from '~~/server/modules/videos/videos.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, videoInputSchema)

  const slug = input.slug?.trim() ? slugify(input.slug) : slugify(input.title)

  try {
    const id = await createVideo(input, slug)
    return { ok: true, id }
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw createError({ statusCode: 409, statusMessage: `slug「${slug}」已被占用，换一个` })
    }
    throw err
  }
})
