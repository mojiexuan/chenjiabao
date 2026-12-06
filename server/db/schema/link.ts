import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  serial,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core'

import { LINK_STATUSES } from '../../../shared/enums/link'

export const linkStatus = pgEnum('link_status', [...LINK_STATUSES])

/* -------------------------------- 友链 / 社交 ------------------------------- */

export const friendLinks = pgTable('friend_links', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  url: varchar('url', { length: 500 }).notNull(),
  avatar: varchar('avatar', { length: 500 }),
  description: varchar('description', { length: 300 }),
  contactEmail: varchar('contact_email', { length: 191 }),
  status: linkStatus('status').default('pending').notNull(),
  order: integer('order').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('friend_links_status_order_idx').on(t.status, t.order)])

export const socialLinks = pgTable('social_links', {
  id: serial('id').primaryKey(),
  platform: varchar('platform', { length: 60 }).notNull(),
  label: varchar('label', { length: 100 }).notNull(),
  url: varchar('url', { length: 500 }).notNull(),
  icon: varchar('icon', { length: 60 }).notNull(),
  qrcode: varchar('qrcode', { length: 500 }),
  visible: boolean('visible').default(true).notNull(),
  order: integer('order').default(0).notNull(),
}, (t) => [index('social_links_visible_order_idx').on(t.visible, t.order)])

export type FriendLink = typeof friendLinks.$inferSelect
export type SocialLink = typeof socialLinks.$inferSelect
