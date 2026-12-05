import { createHmac, timingSafeEqual } from 'node:crypto'

import { jwtSecret } from './env'

/**
 * 极简 HS256 JWT。
 *
 * 站点只需要「自己签、自己验」这一种用法，不引第三方库：头部固定、算法固定，
 * 签名和校验加起来几十行，免得为一个小需求背一个依赖。
 * 不要拿它去兼容外部 JWT —— 换算法或加声明前先看这里。
 */
export type JwtPayload = {
  /** 用户 id */
  sub: string
  /** 会话 id：对应 sessions 表里那行吊销记录 */
  jti: string
  /** 签发时间（秒） */
  iat: number
  /** 过期时间（秒） */
  exp: number
}

const HEADER = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url')
}

function sign(data: string): string {
  return createHmac('sha256', jwtSecret()).update(data).digest('base64url')
}

/** `ttlSeconds` 之后过期；payload 里只放 sub 和 jti，用户资料每次回库取。 */
export function signJwt(payload: { sub: string; jti: string }, ttlSeconds: number): string {
  const now = Math.floor(Date.now() / 1000)
  const body = base64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }))
  const data = `${HEADER}.${body}`
  return `${data}.${sign(data)}`
}

/** 验签 + 校验过期。任何一步不对都返回 null，不区分原因。 */
export function verifyJwt(token: string): JwtPayload | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null

  const [header, body, signature] = parts as [string, string, string]
  const expected = sign(`${header}.${body}`)
  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null

  try {
    const head = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as {
      alg?: string
    }
    if (head.alg !== 'HS256') return null

    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >
    const { sub, jti, iat, exp } = payload
    if (
      typeof sub !== 'string' ||
      typeof jti !== 'string' ||
      typeof iat !== 'number' ||
      typeof exp !== 'number'
    ) {
      return null
    }
    if (exp <= Math.floor(Date.now() / 1000)) return null

    return { sub, jti, iat, exp }
  } catch {
    return null
  }
}
