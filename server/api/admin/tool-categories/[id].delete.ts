import { deleteToolCategory } from '~~/server/modules/toolbox/toolbox.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')
  await deleteToolCategory(id)
  return { ok: true }
})
