import { createHash, timingSafeEqual } from 'node:crypto'

import type { AccountProfile, AccountProfileSummary, AccountSession } from '#shared/types/account'

import { verifyJwt } from '../../utils/jwt'
import { uploadBuffer } from '../../utils/oss'
import {
  getAccountProfile,
  listActiveSessions,
  revokeOwnSession as revokeOwnSessionInDb,
  updateAccountProfile as updateAccountProfileInDb,
} from './account.repository'
import type { AccountProfileInput, AccountSessionRow } from './account.types'

/**
 * 库里只存 jti 的 SHA-256，不存 token 本身。
 * 这里和 auth-token.ts 用同一个算法 —— 设备列表要靠它认出「当前设备」。
 */
function hashToken(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex')
  const bufB = Buffer.from(b, 'hex')
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

function toAccountSession(row: AccountSessionRow, currentHash: string | null): AccountSession {
  const { tokenHash, ...rest } = row
  return {
    ...rest,
    current: Boolean(currentHash && safeEqualHex(tokenHash, currentHash)),
  }
}

export function getMyProfile(userId: number): Promise<AccountProfile | null> {
  return getAccountProfile(userId)
}

export async function updateAccountProfile(
  userId: number,
  input: AccountProfileInput,
): Promise<AccountProfileSummary | null> {
  return updateAccountProfileInDb(userId, input)
}

/** 给设备列表标出「就是你现在用的这个」，token 哈希本身不下发。 */
export async function listAccountSessions(
  userId: number,
  currentToken: string | null,
): Promise<AccountSession[]> {
  const rows = await listActiveSessions(userId)

  const jti = currentToken ? verifyJwt(currentToken)?.jti : null
  const currentHash = jti ? hashToken(jti) : null

  return rows.map((row) => toAccountSession(row, currentHash))
}

export async function revokeAccountSession(userId: number, sessionId: number) {
  return revokeOwnSessionInDb(userId, sessionId)
}

/**
 * 头像上传。不复用媒体库：媒体库是站长的素材管理，
 * 不该被普通用户的头像灌进去。
 */
export async function uploadAccountAvatar(params: {
  buffer: Buffer
  filename: string
  contentType: string
}): Promise<string> {
  const { url } = await uploadBuffer(params)
  return url
}
