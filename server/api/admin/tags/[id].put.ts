import { updateTag } from '~~/server/modules/taxonomy/taxonomy.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const { name } = await validateBody(event, tagInputSchema)

  try {
    await updateTag(id, name)
    return { ok: true }
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw createError({ statusCode: 409, statusMessage: '重名了，换一个' })
    }
    throw err
  }
})
