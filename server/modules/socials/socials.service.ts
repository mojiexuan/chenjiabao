import type { z } from 'zod'

import type { socialInputSchema } from '#shared/schemas/content'

import {
  deleteSocialLink as deleteSocialLinkInDb,
  insertSocialLink,
  updateSocialLink as updateSocialLinkInDb,
} from './socials.repository'

type SocialInput = z.infer<typeof socialInputSchema>

export async function createSocialLink(input: SocialInput) {
  return insertSocialLink(input)
}

export async function updateSocialLink(id: number, input: SocialInput) {
  await updateSocialLinkInDb(id, input)
}

export async function deleteSocialLink(id: number) {
  await deleteSocialLinkInDb(id)
}
