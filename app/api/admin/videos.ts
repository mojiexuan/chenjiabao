import type { VideoProvider } from '#shared/enums/video'
import type { AdminVideoRow } from '#shared/types/video'

import { http, request } from '../client'

export const ADMIN_VIDEOS_PATH = '/api/admin/videos'

export type VideoInput = {
  title: string
  slug?: string
  description?: string
  provider: VideoProvider
  videoUrl: string
  thumbnail?: string
  duration?: number | null
  visible: boolean
  order: number
}

export const adminVideosApi = {
  path: ADMIN_VIDEOS_PATH,
  list: () => request<AdminVideoRow[]>(ADMIN_VIDEOS_PATH),
  create: (body: VideoInput) => http.post<{ ok: true; id: number }>(ADMIN_VIDEOS_PATH, body),
  update: (id: number, body: VideoInput) =>
    http.put<{ ok: true }>(`${ADMIN_VIDEOS_PATH}/${id}`, body),
  remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_VIDEOS_PATH}/${id}`),
}
