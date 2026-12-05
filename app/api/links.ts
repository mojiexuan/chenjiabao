import type { FriendLinkPublic } from '#shared/types/link'

import { http, request } from './client'

export const LINKS_PATH = '/api/links'

/** 友链申请表单。昵称是蜜罐字段，服务端会丢弃。 */
export type LinkApplyInput = {
  name: string
  url: string
  avatar?: string
  description: string
  contactEmail: string
  nickname?: string
}

export const linksApi = {
  path: LINKS_PATH,
  list: () => request<FriendLinkPublic[]>(LINKS_PATH),
  apply: (body: LinkApplyInput) =>
    http.post<{ ok: true; message: string }>(LINKS_PATH, body),
}
