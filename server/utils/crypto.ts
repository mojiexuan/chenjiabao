import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto'

import { secretPepper } from './env'

const PREFIX = 'enc:v1:'
const KEY = createHash('sha256').update(`comment-email:${secretPepper()}`).digest()

/** 评论邮箱加密；旧数据没有前缀时原样返回，兼容迁移前明文。 */
export function encryptSensitive(value: string): string {
  if (!value || value.startsWith(PREFIX)) return value

  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', KEY, iv)
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return `${PREFIX}${Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString('base64url')}`
}

export function decryptSensitive(value: string): string {
  if (!value || !value.startsWith(PREFIX)) return value

  try {
    const data = Buffer.from(value.slice(PREFIX.length), 'base64url')
    const iv = data.subarray(0, 12)
    const tag = data.subarray(-16)
    const ciphertext = data.subarray(12, -16)
    const decipher = createDecipheriv('aes-256-gcm', KEY, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    return '[无法解密]'
  }
}

/** 邮箱稳定哈希：用于头像配色和后台精确搜索，不能反推 */
export function hashEmail(value: string): string {
  return createHmac('sha256', secretPepper()).update(value.trim().toLowerCase()).digest('hex')
}
