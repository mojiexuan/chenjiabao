import { updateTimeline } from '~~/server/modules/timeline/timeline.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')
  const input = await validateBody(event, timelineInputSchema)
  await updateTimeline(id, input)
  return { ok: true }
})
