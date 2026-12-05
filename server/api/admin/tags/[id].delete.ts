export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  await deleteTag(id)
  return { ok: true }
})
