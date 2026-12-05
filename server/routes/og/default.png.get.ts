/** 站点级 OG 图，给首页和没有单独封面的页面用 */
export default defineEventHandler(async (event) => {
  const settings = await getSettings()

  const png = await renderOgImageCached('site-default', {
    title: settings.siteDescription || settings.siteName,
    siteName: settings.siteName,
    meta: [settings.authorName || settings.siteName, '个人站点'],
  })

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=86400, s-maxage=604800')
  return png
})
