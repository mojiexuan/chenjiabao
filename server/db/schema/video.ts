import { sql } from 'drizzle-orm'
import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core'

import { VIDEO_PROVIDERS } from '../../../shared/enums/video'

export const videoProvider = pgEnum('video_provider', [...VIDEO_PROVIDERS])

/* ---------------------------------- 视频 ---------------------------------- */

export const videos = pgTable(
  'videos',
  {
    id: serial('id').primaryKey(),
    slug: varchar('slug', { length: 191 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    provider: videoProvider('provider').default('bilibili').notNull(),
    videoUrl: varchar('video_url', { length: 500 }).notNull(),
    thumbnail: varchar('thumbnail', { length: 500 }),
    duration: integer('duration'),
    visible: boolean('visible').default(true).notNull(),
    order: integer('order').default(0).notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('videos_slug_idx').on(t.slug),
    index('videos_visible_order_idx').on(t.visible, t.order),
    index('videos_title_trgm_idx').using('gin', sql`${t.title} gin_trgm_ops`),
  ],
)

export type Video = typeof videos.$inferSelect
