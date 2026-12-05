/**
 * 仅用于本地冒烟测试：往 email_codes 插一条已知明文的验证码，
 * 这样就能在没有 SMTP 的环境下驱动 /api/auth/verify-code。
 *
 * 用法: tsx scripts/inject-test-code.ts <email> <6位码>
 */
import 'dotenv/config'

import { createHmac } from 'node:crypto'

import pg from 'pg'

import { databaseUrl, secretPepper } from '../server/utils/env'

const [email, code] = process.argv.slice(2)
if (!email || !/^\d{6}$/.test(code ?? '')) {
  console.error('用法: tsx scripts/inject-test-code.ts <email> <6位码>')
  process.exit(1)
}

const codeHash = createHmac('sha256', secretPepper())
  .update(`${email.toLowerCase()}:${code}`)
  .digest('hex')

const pool = new pg.Pool({ connectionString: databaseUrl() })

await pool.query(
  `UPDATE email_codes SET consumed_at = now() WHERE email = $1 AND consumed_at IS NULL`,
  [email.toLowerCase()],
)
await pool.query(
  `INSERT INTO email_codes (email, code_hash, expires_at) VALUES ($1, $2, now() + interval '10 minutes')`,
  [email.toLowerCase(), codeHash],
)
await pool.end()

console.log(`已注入 ${email} 的验证码 ${code}`)
