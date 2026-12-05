import type { TimelineEntry } from '#shared/types/timeline'

import { request } from './client'

export const TIMELINE_PATH = '/api/timeline'

export const timelineApi = {
  path: TIMELINE_PATH,
  list: () => request<TimelineEntry[]>(TIMELINE_PATH),
}
