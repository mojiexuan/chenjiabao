import { listTimeline } from '~~/server/modules/timeline/timeline.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listTimeline()
})
