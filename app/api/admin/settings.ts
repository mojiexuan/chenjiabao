import type { SiteSettings } from '#shared/utils/settings'

import { http, request } from '../client'

export const ADMIN_SETTINGS_PATH = '/api/admin/settings'

export const adminSettingsApi = {
  path: ADMIN_SETTINGS_PATH,
  get: () => request<SiteSettings>(ADMIN_SETTINGS_PATH),
  save: (body: Partial<SiteSettings>) =>
    http.put<{ ok: true }>(ADMIN_SETTINGS_PATH, body),
}
