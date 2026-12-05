import { deleteTimeline } from '~~/server/modules/timeline/timeline.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')
  await deleteTimeline(id)
  return { ok: true }
})
