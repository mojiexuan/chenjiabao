import { eq } from 'drizzle-orm'

import type { AdminSocialLinkRow, SocialLinkPublic } from '#shared/types/social'

import { db } from '../../db'
import { socialLinks } from '../../db/schema'
import type { SocialLinkValues } from './socials.types'

export async function getSocialLinks(): Promise<SocialLinkPublic[]> {
  return db
    .select({
      id: socialLinks.id,
      platform: socialLinks.platform,
      label: socialLinks.label,
      url: socialLinks.url,
      icon: socialLinks.icon,
    })
    .from(socialLinks)
    .where(eq(socialLinks.visible, true))
    .orderBy(socialLinks.order, socialLinks.id)
}

export async function getAdminSocialLinks(): Promise<AdminSocialLinkRow[]> {
  return db.select().from(socialLinks).orderBy(socialLinks.order, socialLinks.id)
}

export async function insertSocialLink(values: SocialLinkValues) {
  const [row] = await db.insert(socialLinks).values(values).returning({ id: socialLinks.id })
  return row!.id
}

export async function updateSocialLink(id: number, values: SocialLinkValues) {
  await db.update(socialLinks).set(values).where(eq(socialLinks.id, id))
}

export async function deleteSocialLink(id: number) {
  await db.delete(socialLinks).where(eq(socialLinks.id, id))
}
