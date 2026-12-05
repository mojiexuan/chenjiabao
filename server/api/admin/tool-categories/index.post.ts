import { createToolCategory } from '~~/server/modules/toolbox/toolbox.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, toolCategoryInputSchema)

  const id = await createToolCategory(input)
  return { ok: true, id }
})
