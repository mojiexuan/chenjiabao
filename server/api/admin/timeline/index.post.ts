import { createTimeline } from '~~/server/modules/timeline/timeline.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, timelineInputSchema)

  const id = await createTimeline(input)
  return { ok: true, id }
})
