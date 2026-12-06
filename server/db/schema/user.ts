import { sql } from 'drizzle-orm'
import {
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

import { USER_ROLES } from '../../../shared/enums/user'

export const userRole = pgEnum('user_role', [...USER_ROLES])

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
  (t) => [
    index('email_codes_email_idx').on(t.email, t.createdAt),
    index('email_codes_expires_idx').on(t.expiresAt),
    // 同一邮箱只能有一封未消费的验证码，避免并发发码留下多个有效码
    uniqueIndex('email_codes_active_email_idx')
      .on(t.email)
      .where(sql`${t.consumedAt} IS NULL`),
  ],
)

/**
 * 登录会话。库里只存 jti 的 SHA-256，明文 token 只在签发时出现。
 * JWT 自带 30 天有效期；这张表负责设备列表和显式吊销。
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
    uniqueIndex('sessions_token_idx').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId, t.expiresAt),
    index('sessions_expires_idx').on(t.expiresAt),
  ],
)

export type User = typeof users.$inferSelect
export type EmailCode = typeof emailCodes.$inferSelect
export type Session = typeof sessions.$inferSelect
