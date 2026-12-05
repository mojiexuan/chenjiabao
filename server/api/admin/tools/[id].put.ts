import { updateTool } from '~~/server/modules/toolbox/toolbox.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')
  const input = await validateBody(event, toolInputSchema)
  await updateTool(id, input)
  return { ok: true }
})
