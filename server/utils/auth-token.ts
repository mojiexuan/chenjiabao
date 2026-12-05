import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'

import { db } from '../db'
import { sessions, users, type UserRole } from '../db/schema'

/** 会话有效期 7 天 —— 站长自用站点，安全性与便利性的折中点 */
export const SESSION_TTL_DAYS = 7
const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60_000

/** 距上次活动超过 1 天才续期，避免每个请求都写库 */
const RENEW_AFTER_MS = 24 * 60 * 60_000

export const AUTH_COOKIE = 'mjx_token'

export type SessionUser = {
  id: number
  email: string
  name: string
  avatar: string | null
  role: UserRole
}

/** 明文 token 只在签发时出现一次，库里只留哈希 */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function generateToken(): string {
  return randomBytes(32).toString('base64url')
}

/**
 * 签发会话：写库 + 下发 HttpOnly Cookie，同时把明文 token 返回给调用方
 * （前端可存起来走 Authorization: Bearer，两种方式都被中间件接受）。
 */
export async function issueSession(
  event: H3Event,
  userId: number,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateToken()
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS)

  await db.insert(sessions).values({
    userId,
    tokenHash: hashToken(token),
    userAgent: getRequestHeader(event, 'user-agent')?.slice(0, 300) ?? null,
    ipHash: clientIpHash(event),
    expiresAt,
  })

  setAuthCookie(event, token, expiresAt)
  return { token, expiresAt }
}

function setAuthCookie(event: H3Event, token: string, expiresAt: Date) {
  setCookie(event, AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    // 本地开发走 http，加 secure 会导致 Cookie 根本存不下来
    secure: !import.meta.dev,
    path: '/',
    expires: expiresAt,
  })
}

/** 从 Cookie 或 Authorization 头取 token，Cookie 优先 */
export function readToken(event: H3Event): string | null {
  const fromCookie = getCookie(event, AUTH_COOKIE)
  if (fromCookie) return fromCookie

  const header = getRequestHeader(event, 'authorization')
  const bearer = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim()
  return bearer || null
}

/**
 * 解析 token 拿到用户。角色等信息**每次都从 users 表读**，
 * 不缓存在 token 里 —— 后台把某人降权后必须立刻生效。
 */
export async function resolveSession(event: H3Event): Promise<SessionUser | null> {
  const token = readToken(event)
  if (!token) return null

  const tokenHash = hashToken(token)
  const [row] = await db
    .select({
      sessionId: sessions.id,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      id: users.id,
      email: users.email,
      name: users.name,
      avatar: users.avatar,
      role: users.role,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .limit(1)

  if (!row) {
    // token 无效就顺手清掉 Cookie，免得每个请求都白查一次库
    if (getCookie(event, AUTH_COOKIE)) deleteCookie(event, AUTH_COOKIE, { path: '/' })
    return null
  }

  await maybeRenew(event, row.sessionId, row.lastSeenAt, token)

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatar: row.avatar,
    role: row.role,
  }
}

/** 滑动续期：活跃用户不会在第 7 天被踢下线 */
async function maybeRenew(event: H3Event, sessionId: number, lastSeenAt: Date, token: string) {
  const now = Date.now()
  if (now - lastSeenAt.getTime() < RENEW_AFTER_MS) return

  const expiresAt = new Date(now + SESSION_TTL_MS)
  await db
    .update(sessions)
    .set({ lastSeenAt: new Date(now), expiresAt })
    .where(eq(sessions.id, sessionId))
  setAuthCookie(event, token, expiresAt)
}

/** 当前设备下线 */
export async function revokeCurrentSession(event: H3Event): Promise<void> {
  const token = readToken(event)
  if (token) {
    await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.tokenHash, hashToken(token)), isNull(sessions.revokedAt)))
  }
  deleteCookie(event, AUTH_COOKIE, { path: '/' })
}

/** 全部设备下线。改密级操作（如角色变更、账号删除）时调用 */
export async function revokeUserSessions(userId: number): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
}

/** 清理过期/已吊销超过一天的记录，登录时顺手调用 */
export async function pruneSessions(): Promise<void> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60_000)
  await db
    .delete(sessions)
    .where(or(lt(sessions.expiresAt, cutoff), lt(sessions.revokedAt, cutoff)))
}

/** 供个人中心展示登录设备列表 */
export async function listUserSessions(userId: number, currentToken: string | null) {
  const rows = await db
    .select({
      id: sessions.id,
      tokenHash: sessions.tokenHash,
      userAgent: sessions.userAgent,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      createdAt: sessions.createdAt,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, userId),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .orderBy(sql`${sessions.lastSeenAt} DESC`)

  const currentHash = currentToken ? hashToken(currentToken) : null

  return rows.map(({ tokenHash, ...rest }) => ({
    ...rest,
    current: Boolean(currentHash && safeEqualHex(tokenHash, currentHash)),
  }))
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex')
  const bufB = Buffer.from(b, 'hex')
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}
