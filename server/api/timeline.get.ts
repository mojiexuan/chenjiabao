import { listTimeline } from '~~/server/modules/timeline/timeline.service'

export default defineEventHandler(() => {
  return listTimeline()
})
