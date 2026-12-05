import { index, integer, pgTable, serial, timestamp, varchar } from 'drizzle-orm/pg-core'

/* -------------------------------- 媒体 / 设置 ------------------------------- */

export const media = pgTable(
  'media',
  {
    id: serial('id').primaryKey(),
    url: varchar('url', { length: 500 }).notNull(),
    key: varchar('key', { length: 500 }).notNull(),
    filename: varchar('filename', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    size: integer('size').notNull(),
    width: integer('width'),
    height: integer('height'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('media_created_idx').on(t.createdAt)],
)

export type Media = typeof media.$inferSelect
