import { relations, sql } from 'drizzle-orm'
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

export const userRole = pgEnum('user_role', ['super_admin', 'user'])
export const postStatus = pgEnum('post_status', ['draft', 'published'])
export const commentStatus = pgEnum('comment_status', ['pending', 'approved', 'spam'])
export const linkStatus = pgEnum('link_status', ['pending', 'approved', 'rejected'])
export const videoProvider = pgEnum('video_provider', ['bilibili', 'youtube', 'self'])

/* ---------------------------------- 用户 ---------------------------------- */

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    email: varchar('email', { length: 191 }).notNull().unique(),
    name: varchar('name', { length: 100 }).notNull(),
    avatar: varchar('avatar', { length: 500 }),
    bio: text('bio'),
    // 系统内第一个注册的用户自动成为超管，之后都是普通用户
    role: userRole('role').default('user').notNull(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  /*
   * 「只能有一个超管」的数据库层保障：在常量 (1) 上建部分唯一索引，
   * 条件限定 role = 'super_admin'，于是第二条超管记录会被库直接拒绝。
   * 应用层也有判断，两层都在才算稳。
   *
   * 必须在这里声明出来 —— 它本来只存在于 0000 迁移和数据库里，
   * schema 没声明会让 `db:push` 判定它多余并 DROP 掉，
   * 静默丢掉这层保护（实测 push 会提示 DROP INDEX）。
   */
  (t) => [
    uniqueIndex('users_single_super_admin_idx')
      .on(sql`(1)`)
      .where(sql`${t.role} = 'super_admin'`),
  ],
)

/** 邮箱验证码：只存哈希，验证后立即标记消费 */
export const emailCodes = pgTable(
  'email_codes',
  {
    id: serial('id').primaryKey(),
    email: varchar('email', { length: 191 }).notNull(),
    codeHash: varchar('code_hash', { length: 64 }).notNull(),
    attempts: integer('attempts').default(0).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipHash: varchar('ip_hash', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('email_codes_email_idx').on(t.email, t.createdAt)],
)

/**
 * 登录会话（Token 鉴权）。
 * 只存 token 的 SHA-256，库被读走也无法拿去登录。
 * 有效期 7 天，`lastSeenAt` 支持滑动续期，`revokedAt` 支持单端/全端下线。
 */
export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    userAgent: varchar('user_agent', { length: 300 }),
    ipHash: varchar('ip_hash', { length: 64 }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // 每次请求都按 tokenHash 查，必须唯一索引
    uniqueIndex('sessions_token_idx').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId, t.expiresAt),
  ],
)

/* ---------------------------------- 分类 ---------------------------------- */

export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    slug: varchar('slug', { length: 191 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    description: text('description'),
    color: varchar('color', { length: 20 }).default('#D97757').notNull(),
    order: integer('order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('categories_slug_idx').on(t.slug)],
)

/* ---------------------------------- 标签 ---------------------------------- */

export const tags = pgTable(
  'tags',
  {
    id: serial('id').primaryKey(),
    slug: varchar('slug', { length: 191 }).notNull(),
    name: varchar('name', { length: 60 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('tags_slug_idx').on(t.slug), uniqueIndex('tags_name_idx').on(t.name)],
)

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
  ],
)

/**
 * 文章的附加封面（详情页横幅轮播用）。
 *
 * 主封面仍然存在 `posts.coverImage`：卡片、OG 图、RSS 都只需要一张，
 * 放在主表上列表查询就不用 join。这张表只在详情页取，存第二张起的图。
 */
export const postCovers = pgTable(
  'post_covers',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    url: varchar('url', { length: 500 }).notNull(),
    // 宽高用于横幅占位，避免图片加载完成时跳版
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
  (t) => [primaryKey({ columns: [t.postId, t.tagId] })],
)

/* ---------------------------------- 评论 ---------------------------------- */

export const comments = pgTable(
  'comments',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    parentId: integer('parent_id'),
    // 登录用户留言时关联账号；游客评论为 null
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    authorName: varchar('author_name', { length: 60 }).notNull(),
    authorEmail: varchar('author_email', { length: 191 }).notNull(),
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
  ],
)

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
  (t) => [uniqueIndex('videos_slug_idx').on(t.slug)],
)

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
  (t) => [uniqueIndex('albums_slug_idx').on(t.slug)],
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
  (t) => [index('photos_album_idx').on(t.albumId, t.order)],
)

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
})

export const socialLinks = pgTable('social_links', {
  id: serial('id').primaryKey(),
  platform: varchar('platform', { length: 60 }).notNull(),
  label: varchar('label', { length: 100 }).notNull(),
  url: varchar('url', { length: 500 }).notNull(),
  icon: varchar('icon', { length: 60 }).notNull(),
  qrcode: varchar('qrcode', { length: 500 }),
  visible: boolean('visible').default(true).notNull(),
  order: integer('order').default(0).notNull(),
})

/* ---------------------------------- 项目 ---------------------------------- */

/**
 * 外部项目：自己做的、部署在别处的东西（工具站、开源库、小游戏……）。
 * 站内只做索引，详情都跳出去，所以没有 slug 和正文。
 * techStack 存逗号分隔的文本而不是关联表 —— 只用来展示，不做筛选。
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

export const siteSettings = pgTable('site_settings', {
  key: varchar('key', { length: 100 }).primaryKey(),
  value: text('value'),
})

/* --------------------------------- 关系定义 -------------------------------- */

export const postsRelations = relations(posts, ({ one, many }) => ({
  category: one(categories, {
    fields: [posts.categoryId],
    references: [categories.id],
  }),
  postsToTags: many(postsToTags),
  comments: many(comments),
  covers: many(postCovers),
}))

export const postCoversRelations = relations(postCovers, ({ one }) => ({
  post: one(posts, { fields: [postCovers.postId], references: [posts.id] }),
}))

export const categoriesRelations = relations(categories, ({ many }) => ({
  posts: many(posts),
}))

export const tagsRelations = relations(tags, ({ many }) => ({
  postsToTags: many(postsToTags),
}))

export const postsToTagsRelations = relations(postsToTags, ({ one }) => ({
  post: one(posts, { fields: [postsToTags.postId], references: [posts.id] }),
  tag: one(tags, { fields: [postsToTags.tagId], references: [tags.id] }),
}))

export const commentsRelations = relations(comments, ({ one, many }) => ({
  post: one(posts, { fields: [comments.postId], references: [posts.id] }),
  parent: one(comments, {
    fields: [comments.parentId],
    references: [comments.id],
    relationName: 'commentReplies',
  }),
  replies: many(comments, { relationName: 'commentReplies' }),
}))

export const albumsRelations = relations(albums, ({ many }) => ({
  photos: many(photos),
}))

export const photosRelations = relations(photos, ({ one }) => ({
  album: one(albums, { fields: [photos.albumId], references: [albums.id] }),
}))

/* --------------------------------- 类型导出 -------------------------------- */

export type User = typeof users.$inferSelect
export type UserRole = (typeof userRole.enumValues)[number]
export type EmailCode = typeof emailCodes.$inferSelect
export type Session = typeof sessions.$inferSelect
export type Post = typeof posts.$inferSelect
export type NewPost = typeof posts.$inferInsert
export type PostCover = typeof postCovers.$inferSelect
export type Category = typeof categories.$inferSelect
export type Tag = typeof tags.$inferSelect
export type Comment = typeof comments.$inferSelect
export type Video = typeof videos.$inferSelect
export type Album = typeof albums.$inferSelect
export type Photo = typeof photos.$inferSelect
export type FriendLink = typeof friendLinks.$inferSelect
export type SocialLink = typeof socialLinks.$inferSelect
export type Media = typeof media.$inferSelect
