import { getPosts } from '~~/server/modules/posts/posts.repository'

export default defineEventHandler(async (event) => {
  const [settings, base, { items }] = await Promise.all([
    getSettings(),
    resolveSiteUrl(),
    getPosts({ perPage: 50, withTotal: false }),
  ])

  const entries = items
    .map(
      (p) => `    <item>
      <title>${escapeHtml(p.title)}</title>
      <link>${base}/posts/${p.slug}</link>
      <guid isPermaLink="true">${base}/posts/${p.slug}</guid>
      <pubDate>${p.publishedAt ? new Date(p.publishedAt).toUTCString() : ''}</pubDate>
      <description>${escapeHtml(p.excerpt ?? '')}</description>${
        p.category ? `\n      <category>${escapeHtml(p.category.name)}</category>` : ''
      }
    </item>`,
    )
    .join('\n')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeHtml(settings.siteName)}</title>
    <link>${base}</link>
    <description>${escapeHtml(settings.siteDescription)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${base}/rss.xml" rel="self" type="application/rss+xml"/>
${entries}
  </channel>
</rss>`

  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=3600, s-maxage=3600')
  return xml
})
