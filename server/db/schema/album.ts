import { sql } from 'drizzle-orm'
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core'

/* -------------------------------- 相册 / 图片 ------------------------------- */

export const albums = pgTable(
  'albums',
  {
    id: serial('id').primaryKey(),
    slug: varchar('slug', { length: 191 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    coverImage: varchar('cover_image', { length: 500 }),
    visible: boolean('visible').default(true).notNull(),
    order: integer('order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('albums_slug_idx').on(t.slug),
    index('albums_visible_order_idx').on(t.visible, t.order),
    index('albums_title_trgm_idx').using('gin', sql`${t.title} gin_trgm_ops`),
  ],
)

export const photos = pgTable(
  'photos',
  {
    id: serial('id').primaryKey(),
    albumId: integer('album_id').references(() => albums.id, { onDelete: 'cascade' }),
    url: varchar('url', { length: 500 }).notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    blurDataUrl: text('blur_data_url'),
    caption: varchar('caption', { length: 300 }),
    location: varchar('location', { length: 120 }),
    takenAt: timestamp('taken_at', { withTimezone: true }),
    order: integer('order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('photos_album_idx').on(t.albumId, t.order),
    index('photos_taken_idx').on(t.takenAt),
  ],
)

export type Album = typeof albums.$inferSelect
export type Photo = typeof photos.$inferSelect
