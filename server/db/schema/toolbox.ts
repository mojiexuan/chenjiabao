import { index, integer, pgTable, serial, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core'

/* -------------------------------- 在用的工具 ------------------------------- */

/** 关于页「在用的工具」的分类，分类下挂具体工具。 */
export const toolCategories = pgTable(
  'tool_categories',
  {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 60 }).notNull(),
    order: integer('order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('tool_categories_name_idx').on(t.name),
    index('tool_categories_order_idx').on(t.order),
  ],
)

export const tools = pgTable(
  'tools',
  {
    id: serial('id').primaryKey(),
    categoryId: integer('category_id')
      .notNull()
      .references(() => toolCategories.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    order: integer('order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('tools_category_order_idx').on(t.categoryId, t.order)],
)

export type ToolCategoryRow = typeof toolCategories.$inferSelect
export type ToolRow = typeof tools.$inferSelect
