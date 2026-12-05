import type { SocialLinkPublic } from '#shared/types/social'

import { request } from './client'

export const SOCIALS_PATH = '/api/socials'

export const socialsApi = {
  path: SOCIALS_PATH,
  list: () => request<SocialLinkPublic[]>(SOCIALS_PATH),
}
