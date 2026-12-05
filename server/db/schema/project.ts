import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core'

/* ---------------------------------- 项目 ---------------------------------- */

/**
 * 外部项目：自己做的、部署在别处的东西（工具站、开源库、小游戏……）。
 * 站内只做索引，详情都跳出去，所以没有 slug 和正文。
 */
export const projects = pgTable(
  'projects',
  {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 100 }).notNull(),
    description: varchar('description', { length: 300 }),
    url: varchar('url', { length: 500 }).notNull(),
    repoUrl: varchar('repo_url', { length: 500 }),
    coverImage: varchar('cover_image', { length: 500 }),
    techStack: varchar('tech_stack', { length: 200 }),
    year: integer('year'),
    featured: boolean('featured').default(false).notNull(),
    visible: boolean('visible').default(true).notNull(),
    order: integer('order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('projects_visible_order_idx').on(t.visible, t.order)],
)

export type Project = typeof projects.$inferSelect
