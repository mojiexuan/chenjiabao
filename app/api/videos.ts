import type { VideoItem } from '#shared/types/video'

import { request } from './client'

export const VIDEOS_PATH = '/api/videos'

export const videosApi = {
  path: VIDEOS_PATH,
  list: () => request<VideoItem[]>(VIDEOS_PATH),
}
