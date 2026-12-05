import { getPostOgMeta } from '~~/server/modules/posts/posts.repository'

/**
 * 文章 OG 图。标题从库里取而不是从查询串取 ——
 * 否则这就是个任意文字渲染接口，谁都能拿去生成图片刷 CPU。
 */
export default defineEventHandler(async (event) => {
  // 用 catch-all 而不是 [slug].png.get.ts —— 后者 Nitro 会把参数名解析成
  // 「slug.png」，getRouterParam('slug') 拿不到值
  const slug = getRouterParam(event, 'slug')?.replace(/\.png$/, '')
  if (!slug) throw createError({ statusCode: 400, statusMessage: '缺少 slug' })

  const post = await getPostOgMeta(slug)

  // 草稿和不存在的文章都不给图，避免通过 OG 接口探测未发布内容
  if (!post) throw createError({ statusCode: 404, statusMessage: '文章不存在' })

  const settings = await getSettings()

  const png = await renderOgImageCached(`post:${slug}`, {
    title: post.title,
    siteName: settings.siteName,
    eyebrow: post.categoryName ?? undefined,
    meta: [
      post.publishedAt ? formatDate(post.publishedAt, 'yyyy年M月d日') : null,
      post.readingTime ? `约 ${post.readingTime} 分钟读完` : null,
    ],
  })

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=86400, s-maxage=604800')
  return png
})
