import { index, pgTable, serial, timestamp, varchar } from 'drizzle-orm/pg-core'

/** 关于页的「时间线」节点。时间存 UTC，后台按本地时间录入。 */
export const timelineEntries = pgTable(
  'timeline_entries',
  {
    id: serial('id').primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    description: varchar('description', { length: 1000 }).notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('timeline_entries_occurred_idx').on(t.occurredAt)],
)

export type TimelineEntryRow = typeof timelineEntries.$inferSelect
