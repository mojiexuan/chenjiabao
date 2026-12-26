import { z } from 'zod'

/** 环境变量统一入口：集中声明、启动校验，业务代码不直接读 process.env。 */
const schema = z.object({
  /* 数据库 */
  DB_NAME: z.string().trim().min(1).default('chenjiabao_blog'),
  DB_USER: z.string().trim().min(1).default('chenjiabao_blog'),
  DB_PASSWORD: z.string().min(1),
  DB_HOST: z.string().trim().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().positive().default(5432),

  /* Redis 可选；没有配置时限流退回单机内存 */
  REDIS_HOST: z.string().trim().optional(),
  REDIS_PORT: z.coerce.number().int().positive().optional(),

  /* 会话密钥 */
  NUXT_SESSION_PASSWORD: z.string().min(32),

  /* 首个超管白名单；不配置时沿用旧规则（第一个注册用户） */
  ADMIN_EMAIL: z.string().trim().email().optional(),

  /* 邮件可选 */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),

  /* OSS 可选 */
  ALIBABA_CLOUD_OSS_REGION: z.string().optional(),
  ALIBABA_CLOUD_OSS_ACCESS_KEY_ID: z.string().optional(),
  ALIBABA_CLOUD_OSS_ACCESS_KEY_SECRET: z.string().optional(),
  ALIBABA_CLOUD_OSS_BUCKET_NAME: z.string().optional(),
  ALIBABA_CLOUD_OSS_ENDPOINT: z.string().optional(),

  // Nitro 会在编译时替换静态的 process.env.NODE_ENV，动态读取 process.env[key] 则不会。
  NODE_ENV: z.string().default(process.env.NODE_ENV || 'development'),
})

export type Env = z.infer<typeof schema>

const HINTS: Record<string, string> = {
  DB_PASSWORD: '数据库密码，需与 docker-compose 中的 DB_PASSWORD 一致',
  NUXT_SESSION_PASSWORD: '至少 32 位随机串，可用 openssl rand -base64 32 生成',
  ADMIN_EMAIL: '生产环境必填；只有这个邮箱能获得超级管理员权限',
}

let cached: Env | null = null

/** dotenv 会把 `KEY=` 读成空字符串；统一归一成 undefined，避免被当成已配置 */
function raw(): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {}
  for (const key of Object.keys(schema.shape)) {
    const value = process.env[key]
    out[key] = value === undefined || value.trim() === '' ? undefined : value
  }
  return out
}

export function getEnv(): Env {
  if (cached) return cached

  const parsed = schema.safeParse(raw())
  if (!parsed.success) throw new Error(formatIssues(parsed.error))
  cached = parsed.data
  return cached
}

function formatIssues(error: z.ZodError): string {
  const lines = error.issues.map((issue) => {
    const key = String(issue.path[0] ?? '?')
    const hint = HINTS[key]
    return `  · ${key}: ${issue.message}${hint ? `\n      ${hint}` : ''}`
  })
  return `环境变量校验失败（请检查 .env，可参考 .env.example）：\n${lines.join('\n')}`
}

export function checkEnv(): void {
  getEnv()
}

/* --------------------------- 分组访问器 --------------------------- */

export function mailConfig() {
  const env = getEnv()
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) return null
  return {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
  }
}

export function ossConfig() {
  const env = getEnv()
  const accessKeyId = env.ALIBABA_CLOUD_OSS_ACCESS_KEY_ID
  const accessKeySecret = env.ALIBABA_CLOUD_OSS_ACCESS_KEY_SECRET
  const bucket = env.ALIBABA_CLOUD_OSS_BUCKET_NAME
  const endpoint = env.ALIBABA_CLOUD_OSS_ENDPOINT
  if (!accessKeyId || !accessKeySecret || !bucket || !endpoint) return null
  return {
    region: env.ALIBABA_CLOUD_OSS_REGION ?? '',
    accessKeyId,
    accessKeySecret,
    bucket,
    endpoint,
  }
}

export function secretPepper(): string {
  return getEnv().NUXT_SESSION_PASSWORD
}

export function jwtSecret(): string {
  return getEnv().NUXT_SESSION_PASSWORD
}

export function databaseUrl(): string {
  const { DB_NAME, DB_USER, DB_PASSWORD, DB_HOST, DB_PORT } = getEnv()
  const user = encodeURIComponent(DB_USER)
  const password = encodeURIComponent(DB_PASSWORD)
  const database = encodeURIComponent(DB_NAME)
  return `postgresql://${user}:${password}@${DB_HOST}:${DB_PORT}/${database}`
}

export function redisUrl(): string | undefined {
  const { REDIS_HOST, REDIS_PORT } = getEnv()
  if (!REDIS_HOST || !REDIS_PORT) return undefined
  return `redis://${REDIS_HOST}:${REDIS_PORT}`
}

export function isProduction(): boolean {
  return getEnv().NODE_ENV === 'production'
}
