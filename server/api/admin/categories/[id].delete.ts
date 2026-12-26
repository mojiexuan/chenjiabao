import { deleteCategory } from '~~/server/modules/taxonomy/taxonomy.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const used = await deleteCategory(id)
  if (used > 0) {
    throw createError({
      statusCode: 409,
      statusMessage: `还有 ${used} 篇文章在这个分类下，先移走再删`,
    })
  }

  return { ok: true }
})
