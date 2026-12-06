import Redis from 'ioredis'

import { logError } from './logger'

/**
 * Redis 连接。未配置 REDIS_HOST / REDIS_PORT 时返回 null，限流回退到内存。
 * 多实例部署需要配置，否则每个实例各算一份限流。
 */
const globalForRedis = globalThis as unknown as { redis?: Redis | null }

function createClient(): Redis | null {
  const url = redisUrl()
  if (!url) return null

  const client = new Redis(url, {
    // 命令层面快速失败，让调用方回退到内存，不要挂住请求
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    // 永不放弃重连：返回 null 会让客户端永久进入 end 状态，
    // 那样 Redis 重启后必须重启应用才能恢复。延迟封顶 5 秒。
    retryStrategy: (times) => Math.min(times * 200, 5000),
    lazyConnect: false,
  })

  client.on('error', (err) => {
    // ioredis 会自己重连，这里只是别让未捕获的 error 事件把进程带崩
    logError('redis', '连接错误', err)
  })

  return client
}

// 开发环境热更新会重复执行模块，复用连接
export function getRedis(): Redis | null {
  if (globalForRedis.redis !== undefined) return globalForRedis.redis
  const client = createClient()
  globalForRedis.redis = client
  return client
}

/** 最近一次失败的时间，用来做熔断，避免 Redis 挂掉时每个请求都白等 */
let lastFailureAt = 0
const BREAKER_MS = 10_000

export function markRedisFailure() {
  lastFailureAt = Date.now()
}

/**
 * 等连接就绪。冷启动时第一个请求会走到这里等一下 ——
 * 不等的话它会拿到「stream isn't writeable」直接回退内存，
 * 那个窗口里限流就变成按实例各算一份了。
 *
 * Redis 真的挂了时靠熔断跳过等待，否则每个请求都要白等一个超时。
 */
export async function waitForRedis(timeoutMs = 1500): Promise<Redis | null> {
  if (Date.now() - lastFailureAt < BREAKER_MS) return null

  const client = getRedis()
  if (!client) return null
  if (client.status === 'ready') return client
  if (client.status === 'end') {
    markRedisFailure()
    return null
  }

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      cleanup()
      markRedisFailure()
      resolve(null)
    }, timeoutMs)

    const onReady = () => {
      cleanup()
      resolve(client)
    }
    const onError = () => {
      cleanup()
      markRedisFailure()
      resolve(null)
    }
    function cleanup() {
      clearTimeout(timer)
      client!.off('ready', onReady)
      client!.off('error', onError)
    }

    client.once('ready', onReady)
    client.once('error', onError)
  })
}
