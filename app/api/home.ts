import type { HomeData } from '#shared/types/home'

import { request } from './client'

export const HOME_PATH = '/api/home'

export type HomeStats = HomeData['stats']
export type HomePayload = HomeData

export const homeApi = {
  path: HOME_PATH,
  get: () => request<HomePayload>(HOME_PATH),
}
