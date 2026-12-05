import type { SiteSettings } from '#shared/utils/settings'
import { sql } from 'drizzle-orm'

import { db } from '../db'
import { siteSettings } from '../db/schema'

/**
 * 站点设置读写。每次 SSR 都查库太浪费，所以加一层进程内缓存。
 *
 * 缓存有 TTL 而不是只靠写入时失效 —— 多实例部署时别的实例改了设置，
 * 本实例的失效钩子不会被触发，TTL 是兜底上限。
 */
const CACHE_TTL = 30_000

let cache: { value: SiteSettings; at: number } | null = null

/** 后台保存后立刻生效，不用等 TTL */
export function invalidateSettingsCache() {
  cache = null
}

export async function getSettings(): Promise<SiteSettings> {
  if (cache && Date.now() - cache.at < CACHE_TTL) return cache.value

  const rows = await db
    .select({ key: siteSettings.key, value: siteSettings.value })
    .from(siteSettings)

  const stored = new Map(rows.map((r) => [r.key, r.value]))
  const merged = {} as Record<string, unknown>

  for (const key of Object.keys(SETTING_DEFAULTS) as (keyof SiteSettings)[]) {
    // 库里没这条就用默认值；布尔键存在但为 '0' 时要得到 false，所以判 has 而不是判真值
    merged[key] = stored.has(key) ? parseSettingValue(key, stored.get(key)!) : SETTING_DEFAULTS[key]
  }

  const value = merged as SiteSettings
  cache = { value, at: Date.now() }
  return value
}

/**
 * 批量写入。只写传进来的键，没传的保持原样。
 * 写完清进程缓存 + 清 SWR 路由缓存，否则前台最多 300 秒后才看到新设置。
 */
export async function saveSettings(patch: Partial<SiteSettings>) {
  const entries = Object.entries(patch) as [keyof SiteSettings, string | boolean][]
  if (!entries.length) return

  const values = entries.map(([key, value]) => ({
    key,
    value: serializeSettingValue(value),
  }))

  await db
    .insert(siteSettings)
    .values(values)
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value: sql`excluded.value` },
    })

  invalidateSettingsCache()
  await clearRouteCache()
  await clearOgCache()
}

/**
 * 前台页面走 swr 缓存，设置改了必须把旧 HTML 冲掉，否则最多 300 秒后才生效。
 * 不按路径挑着删：页脚、首页这类区块会出现在所有页面上，挑漏一个就是一页旧内容。
 *
 * 只能逐个 removeItem：实测 useStorage('cache').clear() 和 clear('nitro:routes')
 * 在当前 unstorage 版本下对挂载点都是空操作，键会原样留着。
 */
export async function clearRouteCache() {
  try {
    const storage = useStorage('cache')
    const keys = await storage.getKeys('nitro:routes')
    await Promise.all(keys.map((k) => storage.removeItem(k)))
  } catch {
    // 缓存清不掉不该让保存失败，最多是等 swr 自然过期
  }
}

/**
 * 站点绝对地址。优先库里配的，其次环境变量，最后 runtimeConfig 默认值。
 * canonical / RSS / sitemap 全靠它，末尾斜杠统一去掉，避免拼出 //posts。
 */
export async function resolveSiteUrl(): Promise<string> {
  const settings = await getSettings()
  const fallback = useRuntimeConfig().public.siteUrl
  return (settings.siteUrl || fallback || '').replace(/\/+$/, '')
}

/** 项目会出现在 /projects 和首页，改完立刻冲掉页面缓存 */
export const invalidateProjectPages = clearRouteCache
