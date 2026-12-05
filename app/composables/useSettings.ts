import type { PublicSiteSettings } from '#shared/utils/settings'

/**
 * 站点设置的响应式读取口。
 * 值由 plugins/settings.ts 在 SSR 阶段填好并随 payload 下发，组件里直接同步读。
 */
export function useSettings() {
  return useState<PublicSiteSettings>('site-settings', () =>
    pickPublicSettings(SETTING_DEFAULTS),
  )
}

/**
 * 站点绝对地址，末尾无斜杠。canonical、OG、JSON-LD 都用它。
 * 后台没配就退回环境变量 NUXT_PUBLIC_SITE_URL。
 */
export function useSiteUrl() {
  const settings = useSettings()
  const fallback = useRuntimeConfig().public.siteUrl

  return computed(() => (settings.value.siteUrl || fallback || '').replace(/\/+$/, ''))
}
