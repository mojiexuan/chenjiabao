import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'

import { COMMENT_STATUSES } from '../../../shared/enums/comment'
import { posts } from './post'
import { users } from './user'

export const commentStatus = pgEnum('comment_status', [...COMMENT_STATUSES])

/* ---------------------------------- 评论 ---------------------------------- */

export const comments = pgTable(
  'comments',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    parentId: integer('parent_id').references((): AnyPgColumn => comments.id, {
      onDelete: 'cascade',
    }),
    // 登录用户留言时关联账号；游客评论为 null
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    authorName: varchar('author_name', { length: 60 }).notNull(),
    authorEmail: text('author_email').notNull(),
    authorEmailHash: varchar('author_email_hash', { length: 64 }),
    authorWebsite: varchar('author_website', { length: 300 }),
    content: text('content').notNull(),
    status: commentStatus('status').default('pending').notNull(),
    isAuthor: boolean('is_author').default(false).notNull(),
    ipHash: varchar('ip_hash', { length: 64 }),
    userAgent: varchar('user_agent', { length: 300 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('comments_post_status_idx').on(t.postId, t.status),
    index('comments_parent_idx').on(t.parentId),
    index('comments_user_created_idx').on(t.userId, t.createdAt),
    index('comments_status_created_idx').on(t.status, t.createdAt),
    index('comments_email_hash_idx').on(t.authorEmailHash),
  ],
)

export type Comment = typeof comments.$inferSelect
