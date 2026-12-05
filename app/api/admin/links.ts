import type { LinkStatus } from '#shared/enums/link'
import type { AdminFriendLinkRow } from '#shared/types/link'

import { http, request } from '../client'

export const ADMIN_LINKS_PATH = '/api/admin/links'

export type FriendLinkCreateInput = {
  name: string
  url: string
  avatar?: string
  description?: string
  order?: number
}

export const adminLinksApi = {
  path: ADMIN_LINKS_PATH,
  list: () => request<AdminFriendLinkRow[]>(ADMIN_LINKS_PATH),
  create: (body: FriendLinkCreateInput) =>
    http.post<{ ok: true; id: number }>(ADMIN_LINKS_PATH, body),
  setStatus: (id: number, status: LinkStatus) =>
    http.patch<{ ok: true; status: LinkStatus }>(`${ADMIN_LINKS_PATH}/${id}`, { status }),
  remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_LINKS_PATH}/${id}`),
}
