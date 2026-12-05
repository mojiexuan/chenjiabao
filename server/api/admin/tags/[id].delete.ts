import { deleteTag } from '~~/server/modules/taxonomy/taxonomy.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  await deleteTag(id)
  return { ok: true }
})
