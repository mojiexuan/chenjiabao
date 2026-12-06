import { sql } from 'drizzle-orm'
import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core'

import { POST_STATUSES } from '../../../shared/enums/post'
import { categories, tags } from './taxonomy'

export const postStatus = pgEnum('post_status', [...POST_STATUSES])

/* ---------------------------------- 文章 ---------------------------------- */

export const posts = pgTable(
  'posts',
  {
    id: serial('id').primaryKey(),
    slug: varchar('slug', { length: 191 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    excerpt: varchar('excerpt', { length: 500 }),
    content: text('content').notNull(),
    coverImage: varchar('cover_image', { length: 500 }),
    status: postStatus('status').default('draft').notNull(),
    featured: boolean('featured').default(false).notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    categoryId: integer('category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    views: integer('views').default(0).notNull(),
    readingTime: integer('reading_time').default(0).notNull(),
    seoTitle: varchar('seo_title', { length: 255 }),
    seoDescription: varchar('seo_description', { length: 500 }),
    ogImage: varchar('og_image', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('posts_slug_idx').on(t.slug),
    index('posts_status_published_idx').on(t.status, t.publishedAt),
    index('posts_category_idx').on(t.categoryId),
    index('posts_updated_idx').on(t.updatedAt),
    index('posts_title_trgm_idx').using('gin', sql`${t.title} gin_trgm_ops`),
    index('posts_excerpt_trgm_idx').using('gin', sql`${t.excerpt} gin_trgm_ops`),
  ],
)

/**
 * 文章的附加封面（详情页横幅轮播用）。
 * 主封面仍存在 posts.coverImage，这张表只存第二张起的图。
 */
export const postCovers = pgTable(
  'post_covers',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    url: varchar('url', { length: 500 }).notNull(),
    width: integer('width'),
    height: integer('height'),
    order: integer('order').default(0).notNull(),
  },
  (t) => [index('post_covers_post_idx').on(t.postId, t.order)],
)

export const postsToTags = pgTable(
  'posts_to_tags',
  {
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.tagId] }),
    index('posts_to_tags_tag_idx').on(t.tagId),
  ],
)

export type Post = typeof posts.$inferSelect
export type NewPost = typeof posts.$inferInsert
export type PostCover = typeof postCovers.$inferSelect
