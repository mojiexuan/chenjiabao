import type { PublicSiteSettings } from '#shared/utils/settings'

import { request } from './client'

export const SETTINGS_PATH = '/api/settings'

export const settingsApi = {
  path: SETTINGS_PATH,
  /** 公开设置。notifyEmail / analyticsScript 不会下发。 */
  get: () => request<PublicSiteSettings>(SETTINGS_PATH),
}
