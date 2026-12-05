import type { MediaList, MediaRecord } from '#shared/types/media'

import { http, request } from '../client'

export const ADMIN_MEDIA_PATH = '/api/admin/media'
export const ADMIN_UPLOAD_PATH = '/api/admin/upload'

export type AdminMediaItem = MediaRecord
export type AdminMediaList = MediaList

export type AdminMediaQuery = {
  page?: number
  limit?: number
}

export type UploadResult = {
  ok: true
  url: string
  key: string
  width: number | null
  height: number | null
}

export const adminMediaApi = {
  path: ADMIN_MEDIA_PATH,
  list: (query: AdminMediaQuery = {}) => request<AdminMediaList>(ADMIN_MEDIA_PATH, { query }),
  remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_MEDIA_PATH}/${id}`),
  upload: (body: FormData) => http.post<UploadResult>(ADMIN_UPLOAD_PATH, body),
}
