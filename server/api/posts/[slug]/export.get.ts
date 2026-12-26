import { getPostExport } from '~~/server/modules/posts/posts.service'

/**
 * 文章导出：给「复制 Markdown」和「复制给 LLM」共用。
 * 只导出已发布且到点的文章，草稿和不存在都返回 404。
 */
export default defineEventHandler(async (event) => {
  const slug = requireStringParam(event, 'slug')

  const exported = await getPostExport(slug)
  if (!exported) throw createError({ statusCode: 404, statusMessage: '文章不存在' })

  setHeader(event, 'cache-control', 'public, max-age=300')
  return exported
})
