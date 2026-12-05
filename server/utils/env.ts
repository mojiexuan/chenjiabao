/**
 * 环境变量的单一入口。
 *
 * 业务代码不要再直接读 process.env —— 读散了以后就没人说得清
 * 「哪些变量是必需的」「缺了会怎样」，而且缺值时往往静默降级成
 * 空字符串（比如 HMAC 的 pepper 变成空，等于没加密）。
 *
 * 这里把所有变量集中声明、启动时一次校验：
 * - 必需项缺失直接抛错，不给静默降级的机会
 * - 可选功能（邮件/OSS/Redis）缺失则整组关闭，用 xxxReady 标志表达
 *
 * 校验入口见 server/plugins/00.env-check.ts（服务启动时跑）。
 * 脚本（seed 等）在 import 'dotenv/config' 之后 import 本模块即可。
 */
import { z } from 'zod'

/** 出现在报错里的说明，指明这个变量干什么用、怎么补 */
const HINTS: Record<string, string> = {
  NUXT_DATABASE_URL: '数据库连接串，形如 postgres://user:pass@127.0.0.1:5432/dbname',
  NUXT_SESSION_PASSWORD:
    '至少 32 位随机串。同时是验证码 HMAC 的 pepper、限流 IP 哈希的 salt 和 JWT 签名密钥，' +
    '缺失或过短会让验证码可被反推。可用 openssl rand -base64 32 生成',
}

const schema = z.object({
  /* ---------- 必需 ---------- */
  NUXT_DATABASE_URL: z.string().min(1),
  /*
   * 32 位下限不是形式主义：它当 pepper 用，短了就能被暴力枚举。
   * 原先代码里是 `?? ''`，缺失时 HMAC 退化成无密钥哈希。
   */
  NUXT_SESSION_PASSWORD: z.string().min(32),

  /* ---------- 可选：邮件 ---------- */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),

  /* ---------- 可选：对象存储 ---------- */
  ALIBABA_CLOUD_OSS_REGION: z.string().optional(),
  ALIBABA_CLOUD_OSS_ACCESS_KEY_ID: z.string().optional(),
  ALIBABA_CLOUD_OSS_ACCESS_KEY_SECRET: z.string().optional(),
  ALIBABA_CLOUD_OSS_BUCKET_NAME: z.string().optional(),
  ALIBABA_CLOUD_OSS_ENDPOINT: z.string().optional(),

  /* ---------- 可选：Redis ---------- */
  REDIS_URL: z.string().optional(),

  NODE_ENV: z.string().default('development'),
})

export type Env = z.infer<typeof schema>

let cached: Env | null = null

/**
 * dotenv 会把 `KEY=` 读成空字符串而不是 undefined，
 * 空字符串会让 .optional() 判定为「已配置」，于是拿着空 host 去连 SMTP。
 * 这里先把空值归一成 undefined。
 */
function raw(): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {}
  for (const key of Object.keys(schema.shape)) {
    const v = process.env[key]
    out[key] = v === undefined || v.trim() === '' ? undefined : v
  }
  return out
}

/**
 * 读取并校验环境变量。结果缓存，重复调用不重复校验。
 *
 * 故意不在模块顶层就跑 —— 构建期 Nuxt 会扫描 server/utils 做自动导入，
 * 那时没有 .env，顶层抛错会让构建失败。
 */
export function getEnv(): Env {
  if (cached) return cached
  const parsed = schema.safeParse(raw())
  if (!parsed.success) throw new Error(formatIssues(parsed.error))
  cached = parsed.data
  return cached
}

function formatIssues(error: z.ZodError): string {
  const lines = error.issues.map((i) => {
    const key = String(i.path[0] ?? '?')
    const hint = HINTS[key]
    return `  · ${key}: ${i.message}${hint ? `\n      ${hint}` : ''}`
  })
  return `环境变量校验失败（请检查 .env，可参考 .env.example）：\n${lines.join('\n')}`
}

/** 启动时调用：缺配置就让进程带着可读的原因失败，而不是运行到一半才炸 */
export function checkEnv(): void {
  getEnv()
}

/* --------------------------- 分组访问器 --------------------------- */

/** SMTP 三项齐全才算可用，缺任意一项返回 null（调用方据此关闭邮件功能） */
export function mailConfig() {
  const e = getEnv()
  if (!e.SMTP_HOST || !e.SMTP_USER || !e.SMTP_PASS) return null
  return { host: e.SMTP_HOST, port: e.SMTP_PORT, user: e.SMTP_USER, pass: e.SMTP_PASS }
}

/** OSS 需要密钥、桶、域名齐全；region 可空（endpoint 已含地域信息） */
export function ossConfig() {
  const e = getEnv()
  const id = e.ALIBABA_CLOUD_OSS_ACCESS_KEY_ID
  const secret = e.ALIBABA_CLOUD_OSS_ACCESS_KEY_SECRET
  const bucket = e.ALIBABA_CLOUD_OSS_BUCKET_NAME
  const endpoint = e.ALIBABA_CLOUD_OSS_ENDPOINT
  if (!id || !secret || !bucket || !endpoint) return null
  return { region: e.ALIBABA_CLOUD_OSS_REGION ?? '', accessKeyId: id, accessKeySecret: secret, bucket, endpoint }
}

/**
 * 验证码 HMAC 的 pepper / 限流 IP 哈希的 salt。
 * 走必需项，所以这里一定拿得到非空值 —— 调用方不需要再兜底。
 */
export function secretPepper(): string {
  return getEnv().NUXT_SESSION_PASSWORD
}

/**
 * JWT 签名密钥。和验证码 pepper 共用 NUXT_SESSION_PASSWORD：
 * 换掉它会让所有已签发的 token 立刻失效，也会让在途验证码作废。
 */
export function jwtSecret(): string {
  return getEnv().NUXT_SESSION_PASSWORD
}

export function databaseUrl(): string {
  return getEnv().NUXT_DATABASE_URL
}

export function redisUrl(): string | undefined {
  return getEnv().REDIS_URL
}

export function isProduction(): boolean {
  return getEnv().NODE_ENV === 'production'
}
