import { countCategoryPosts } from '~~/server/modules/taxonomy/taxonomy.repository'
import { deleteCategory } from '~~/server/modules/taxonomy/taxonomy.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  // 有文章占用时不允许删，避免文章莫名变成未分类
  const used = await countCategoryPosts(id)
  if (used > 0) {
    throw createError({
      statusCode: 409,
      statusMessage: `还有 ${used} 篇文章在这个分类下，先移走再删`,
    })
  }

  await deleteCategory(id)
  return { ok: true }
})
