import type { TimelineInput } from '#shared/schemas/content'
import type { TimelineEntry } from '#shared/types/timeline'

import { http, request } from '../client'

export const ADMIN_TIMELINE_PATH = '/api/admin/timeline'

export const adminTimelineApi = {
  path: ADMIN_TIMELINE_PATH,
  list: () => request<TimelineEntry[]>(ADMIN_TIMELINE_PATH),
  create: (body: TimelineInput) =>
    http.post<{ ok: true; id: number }>(ADMIN_TIMELINE_PATH, body),
  update: (id: number, body: TimelineInput) =>
    http.put<{ ok: true }>(`${ADMIN_TIMELINE_PATH}/${id}`, body),
  remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_TIMELINE_PATH}/${id}`),
}
