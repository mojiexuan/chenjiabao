import type { PublicSiteSettings } from '#shared/utils/settings'

/**
 * 把站点设置灌进 useState，让组件能同步读。
 *
 * SSR 时阻塞取一次（$fetch 在服务端直接短路到 handler，没有 HTTP 往返），
 * 结果随 payload 传给浏览器，客户端不会再请求。
 *
 * /admin/** 是 ssr:false，插件只在浏览器跑，此时 payload 是空的 ——
 * 走非阻塞补取，避免拖慢后台首屏；标题等处先显示默认值再自动更新。
 */
export default defineNuxtPlugin(async (nuxtApp) => {
  const settings = useSettings()

  if (import.meta.server) {
    try {
      settings.value = await $fetch<PublicSiteSettings>('/api/settings')
    } catch {
      // 数据库连不上时用默认值把页面渲染出来，别整站 500
    }
    return
  }

  // 有 SSR 产物说明 payload 里已经带了设置，不用再请求
  if (nuxtApp.payload.serverRendered) return

  $fetch<PublicSiteSettings>('/api/settings')
    .then((res) => {
      settings.value = res
    })
    .catch(() => {})
})
