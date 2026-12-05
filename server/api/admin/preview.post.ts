import { z } from 'zod'

const schema = z.object({ content: z.string().max(200_000) })

/** 编辑器实时预览：渲染管线和前台完全一致，所见即所得 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const { content } = await validateBody(event, schema)
  return { html: await renderMarkdown(content) }
})
