import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'

import { db } from '../db'
import { sessions, users, type UserRole } from '../db/schema'
import { signJwt, verifyJwt } from './jwt'

/**
 * 登录有效期 30 天。JWT 的 exp 和 sessions.expiresAt 用同一个时间点，
 * 到期后浏览器里的 Cookie 和 localStorage 里的 token 会一起失效。
 */
export const SESSION_TTL_DAYS = 30
const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60_000
const SESSION_TTL_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60

/** 最近活动时间最多一天写一次库，够设备列表看，也不让每个请求都写一次 */
const TOUCH_AFTER_MS = 24 * 60 * 60_000

export const AUTH_COOKIE = 'mjx_token'

export type SessionUser = {
  id: number
  email: string
  name: string
  avatar: string | null
  role: UserRole
}

/** 库里只存 jti 的 SHA-256，不存 token 本身 */
function hashToken(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function generateJti(): string {
  return randomBytes(16).toString('base64url')
}

/**
 * 签发登录：写一条会话记录（设备列表 + 吊销用），签 JWT，下发 Cookie。
 *
 * 会话记录不是登录的必要条件 —— JWT 自带签名和过期时间，
 * 记录丢了 token 仍然有效，只是这台设备会从列表里消失、也无法单独下线。
 * 这是「重启/清表不掉登录」和「能踢设备」之间的折中。
 */
export async function issueSession(
  event: H3Event,
  userId: number,
): Promise<{ token: string; expiresAt: Date }> {
  const jti = generateJti()
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS)

  await db.insert(sessions).values({
    userId,
    // 字段名沿用 tokenHash，存的其实是 jti 的哈希
    tokenHash: hashToken(jti),
    userAgent: getRequestHeader(event, 'user-agent')?.slice(0, 300) ?? null,
    ipHash: clientIpHash(event),
    expiresAt,
  })

  const token = signJwt({ sub: String(userId), jti }, SESSION_TTL_SECONDS)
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

function clearAuthCookie(event: H3Event) {
  deleteCookie(event, AUTH_COOKIE, { path: '/' })
}

/**
 * 从 Authorization 或 Cookie 取 token。
 *
 * Bearer 优先：前端把同一串 token 存在 localStorage 里，Cookie 被清掉时
 * 还能用它把会话补回来；脚本调接口也走这条路。
 */
export function readToken(event: H3Event): string | null {
  const bearer = bearerToken(event)
  if (bearer) return bearer

  return getCookie(event, AUTH_COOKIE) ?? null
}

function bearerToken(event: H3Event): string | null {
  const header = getRequestHeader(event, 'authorization')
  return header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || null
}

/**
 * 解析当前用户。
 *
 * JWT 验签通过后只按 `sub` 回库取用户资料 —— 角色、昵称、头像都是实时值，
 * 后台改权限/删账号立刻生效，不会出现 token 里带着旧角色的问题。
 * `sessions` 表在这里只做可选的吊销检查：记录存在且已吊销就拒绝，
 * 记录不存在则放行（JWT 本身仍然可信）。
 */
export async function resolveSession(event: H3Event): Promise<SessionUser | null> {
  const bearer = bearerToken(event)
  const cookieToken = getCookie(event, AUTH_COOKIE)

  // Bearer 优先；localStorage 里留的是旧 token 时，回落到 Cookie 里的新 token，
  // 否则一个过期的 Bearer 会把本来有效的 Cookie 一起清掉
  let token = bearer ?? cookieToken ?? null
  let payload = token ? verifyJwt(token) : null
  if (!payload && bearer && cookieToken && cookieToken !== bearer) {
    token = cookieToken
    payload = verifyJwt(cookieToken)
  }

  if (!token) return null
  if (!payload) {
    if (cookieToken) clearAuthCookie(event)
    return null
  }

  const userId = Number(payload.sub)
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    clearAuthCookie(event)
    return null
  }

  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      avatar: users.avatar,
      role: users.role,
      createdAt: users.createdAt,
      sessionId: sessions.id,
      lastSeenAt: sessions.lastSeenAt,
      revokedAt: sessions.revokedAt,
    })
    .from(users)
    .leftJoin(
      sessions,
      and(eq(sessions.userId, users.id), eq(sessions.tokenHash, hashToken(payload.jti))),
    )
    .where(eq(users.id, userId))
    .limit(1)

  if (!row) {
    clearAuthCookie(event)
    return null
  }

  // 数据库被清空重建后，自增 id 可能被新账号复用。
  // token 的签发时间早于账号创建时间，说明它属于上一个同 id 的用户，直接拒绝。
  // 留 60 秒余量：注册和签发是同一个请求，秒级时间戳可能差一点。
  if (row.createdAt.getTime() > payload.iat * 1000 + 60_000) {
    clearAuthCookie(event)
    return null
  }

  // 显式吊销（退出、个人中心下线、删号）优先于 JWT 的有效期
  if (row.revokedAt) {
    clearAuthCookie(event)
    return null
  }

  if (row.sessionId !== null && row.lastSeenAt) {
    await touchSession(row.sessionId, row.lastSeenAt)
  }

  // Cookie 被清掉、localStorage 还留着 token 时，用 Bearer 把 Cookie 补回来，
  // 否则页面能识别登录态，后续接口却因为没 Cookie 而 401
  if (cookieToken !== token) {
    setAuthCookie(event, token, new Date(payload.exp * 1000))
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatar: row.avatar,
    role: row.role,
  }
}

/** 设备列表的「最近活动」：一天最多更新一次，避免每个请求都写库 */
async function touchSession(sessionId: number, lastSeenAt: Date) {
  if (Date.now() - lastSeenAt.getTime() < TOUCH_AFTER_MS) return
  await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, sessionId))
}

/** 当前设备下线：吊销对应 jti，并清 Cookie */
export async function revokeCurrentSession(event: H3Event): Promise<void> {
  const token = readToken(event)
  if (token) {
    const payload = verifyJwt(token)
    if (payload) {
      await db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(eq(sessions.tokenHash, hashToken(payload.jti)), isNull(sessions.revokedAt)),
        )
    }
  }
  clearAuthCookie(event)
}

/** 全部设备下线（角色变更、删号时调用） */
export async function revokeUserSessions(userId: number): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
}

/** 清理过期/已吊销超过一天的记录 */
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

  const jti = currentToken ? verifyJwt(currentToken)?.jti : null
  const currentHash = jti ? hashToken(jti) : null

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
