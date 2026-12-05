import { createTool } from '~~/server/modules/toolbox/toolbox.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, toolInputSchema)

  const id = await createTool(input)
  return { ok: true, id }
})
