import { createTag } from '~~/server/modules/taxonomy/taxonomy.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const { name } = await validateBody(event, tagInputSchema)

  try {
    const id = await createTag(name)
    return { ok: true, id }
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw createError({ statusCode: 409, statusMessage: '这个标签已经存在了' })
    }
    throw err
  }
})
