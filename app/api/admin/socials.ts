import type { AdminSocialLinkRow } from '#shared/types/social'

import { http, request } from '../client'

export const ADMIN_SOCIALS_PATH = '/api/admin/socials'

export type SocialInput = {
  platform: string
  label: string
  url: string
  icon: string
  visible: boolean
  order: number
}

export const adminSocialsApi = {
  path: ADMIN_SOCIALS_PATH,
  list: () => request<AdminSocialLinkRow[]>(ADMIN_SOCIALS_PATH),
  create: (body: SocialInput) =>
    http.post<{ ok: true; id: number }>(ADMIN_SOCIALS_PATH, body),
  update: (id: number, body: SocialInput) =>
    http.put<{ ok: true }>(`${ADMIN_SOCIALS_PATH}/${id}`, body),
  remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_SOCIALS_PATH}/${id}`),
}
