import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'

import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm'

import { db } from '../db'
import { emailCodes } from '../db/schema'

export const CODE_TTL_MINUTES = 10
export const MAX_CODE_ATTEMPTS = 5

/**
 * 验证码只存 HMAC，不存明文。
 * 用 SESSION_PASSWORD 当 pepper —— 就算库被读走也无法反推出 6 位码。
 * pepper 在 env.ts 里校验过，这里拿到的一定非空且 >=32 位。
 */
function hashCode(email: string, code: string): string {
  return createHmac('sha256', secretPepper()).update(`${email.toLowerCase()}:${code}`).digest('hex')
}

/** 6 位数字，用 randomInt 保证密码学随机 */
function generateCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** 上一封发出不到 60 秒就不让重发，防刷邮件 */
export async function hasRecentCode(email: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - 60_000)
  const [row] = await db
    .select({ id: emailCodes.id })
    .from(emailCodes)
    .where(and(eq(emailCodes.email, email), gt(emailCodes.createdAt, cutoff)))
    .limit(1)
  return Boolean(row)
}

/**
 * 生成验证码并交给 deliver 发送，只有发送成功才落库。
 *
 * 顺序很重要：如果先落库再发信，发信失败时这条记录已经存在，
 * 60 秒重发保护会把用户锁在门外 —— 他手里根本没有码。
 */
export async function issueCode(
  email: string,
  ipHash: string,
  deliver: (code: string) => Promise<void>,
): Promise<void> {
  const code = generateCode()
  await deliver(code)

  // 旧码作废和新码写入放在同一事务，避免只成功一半
  await db.transaction(async (tx) => {
    await tx
      .update(emailCodes)
      .set({ consumedAt: new Date() })
      .where(and(eq(emailCodes.email, email), isNull(emailCodes.consumedAt)))

    await tx.insert(emailCodes).values({
      email,
      codeHash: hashCode(email, code),
      expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000),
      ipHash,
    })
  })
}

type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'expired' | 'too_many' | 'mismatch' }

export async function verifyCode(email: string, code: string): Promise<VerifyResult> {
  const [row] = await db
    .select()
    .from(emailCodes)
    .where(and(eq(emailCodes.email, email), isNull(emailCodes.consumedAt)))
    .orderBy(desc(emailCodes.createdAt))
    .limit(1)

  if (!row) return { ok: false, reason: 'not_found' }
  if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: 'expired' }
  if (row.attempts >= MAX_CODE_ATTEMPTS) return { ok: false, reason: 'too_many' }

  const expected = Buffer.from(row.codeHash, 'hex')
  const actual = Buffer.from(hashCode(email, code), 'hex')
  const matched = expected.length === actual.length && timingSafeEqual(expected, actual)

  if (!matched) {
    // 条件更新，避免并发请求把尝试次数刷过上限
    await db
      .update(emailCodes)
      .set({ attempts: sql`${emailCodes.attempts} + 1` })
      .where(and(eq(emailCodes.id, row.id), sql`${emailCodes.attempts} < ${MAX_CODE_ATTEMPTS}`))
    return { ok: false, reason: 'mismatch' }
  }

  // 原子消费：并发请求里只有一个能把未消费改成已消费
  const [consumed] = await db
    .update(emailCodes)
    .set({ consumedAt: new Date() })
    .where(and(eq(emailCodes.id, row.id), isNull(emailCodes.consumedAt)))
    .returning({ id: emailCodes.id })

  if (!consumed) return { ok: false, reason: 'not_found' }

  return { ok: true }
}

/** 清掉过期超过一天的记录，登录时顺手调用 */
export async function pruneExpiredCodes(): Promise<void> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60_000)
  await db.delete(emailCodes).where(sql`${emailCodes.expiresAt} < ${cutoff.toISOString()}`)
}
