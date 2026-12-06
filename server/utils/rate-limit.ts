import { createHash } from 'node:crypto'
import type { H3Event } from 'h3'

import { logError } from './logger'

type Bucket = { count: number; resetAt: number }

// 没有 Redis 时的兜底。单实例够用，多实例会各算一份。
const buckets = new Map<string, Bucket>()

/**
 * 客户端 IP。
 *
 * **不能取 X-Forwarded-For 的最左值** —— 那一段是客户端自己可以填的。
 * 部署文档要求 Nginx 用 $proxy_add_x_forwarded_for 把真实地址追加到右边，
 * 所以可信的是最右一段（离我们最近的一层反代写进去的）。
 * X-Real-IP 由反代用 $remote_addr 覆盖，能拿到就优先用它。
 *
 * 两者都没有时退回 socket 地址：本地直连，或者反代没配置这两个头。
 * 那种情况下所有访客会共用同一个桶，限流会变成全站总闸 —— 属于部署问题，
 * 不是这里能兜住的，README 的 Nginx 片段里有对应配置。
 */
function clientIp(event: H3Event): string {
  const realIp = getRequestHeader(event, 'x-real-ip')?.trim()
  if (realIp) return realIp

  const forwardedFor = getRequestHeader(event, 'x-forwarded-for')
  if (forwardedFor) {
    const chain = forwardedFor
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    const nearest = chain.at(-1)
    if (nearest) return nearest
  }

  return getRequestIP(event, { xForwardedFor: false }) ?? 'unknown'
}

export function clientIpHash(event: H3Event): string {
  return createHash('sha256').update(`${clientIp(event)}${secretPepper()}`).digest('hex')
}

/**
 * 固定窗口计数限流。配置 Redis 后走 Redis，多实例共享计数。
 *
 * @returns true 表示放行，false 表示已超限
 */
export async function checkRateLimit(key: string, limit = 3, windowMs = 60_000): Promise<boolean> {
  const redis = await waitForRedis()

  if (redis) {
    try {
      return await checkWithRedis(redis, key, limit, windowMs)
    } catch (err) {
      // Redis 挂了不能把接口一起带下去，退回内存计数
      markRedisFailure()
      logError('rate-limit', 'Redis 不可用，回退内存计数', err)
    }
  }

  return checkInMemory(key, limit, windowMs)
}

/**
 * INCR 和设置过期必须原子。分两条命令发的话，
 * 进程在两条之间挂掉会留下永不过期的键，那个 IP 就被永久封住了。
 */
const INCR_SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return c
`

async function checkWithRedis(
  redis: NonNullable<ReturnType<typeof getRedis>>,
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const count = (await redis.eval(INCR_SCRIPT, 1, `rl:${key}`, windowMs)) as number
  return count <= limit
}

function checkInMemory(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  const bucket = buckets.get(key)

  if (!bucket || now > bucket.resetAt) {
    if (buckets.size >= 10_000) {
      // 极端情况下按插入顺序淘汰最旧的一批，避免 Map 无上限增长
      for (const oldest of buckets.keys()) {
        buckets.delete(oldest)
        if (buckets.size <= 8_000) break
      }
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    cleanup(now)
    return true
  }
  if (bucket.count >= limit) return false
  bucket.count += 1
  return true
}

function cleanup(now: number) {
  if (buckets.size < 500) return
  for (const [k, v] of buckets) if (now > v.resetAt) buckets.delete(k)
}
