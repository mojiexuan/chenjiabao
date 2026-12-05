import { getAlbums } from '~~/server/modules/media/media.repository'
import { getSitemapPosts } from '~~/server/modules/posts/posts.repository'
import {
  getCategoriesWithCount,
  getTagsWithCount,
} from '~~/server/modules/taxonomy/taxonomy.repository'

type Entry = { loc: string; lastmod?: string; changefreq: string; priority: string }

export default defineEventHandler(async (event) => {
  const base = await resolveSiteUrl()

  const [posts, categories, tags, albums] = await Promise.all([
    getSitemapPosts().catch(() => []),
    getCategoriesWithCount().catch(() => []),
    getTagsWithCount().catch(() => []),
    getAlbums().catch(() => []),
  ])

  const entries: Entry[] = [
    { loc: base, changefreq: 'daily', priority: '1.0' },
    { loc: `${base}/posts`, changefreq: 'daily', priority: '0.9' },
    { loc: `${base}/projects`, changefreq: 'monthly', priority: '0.7' },
    { loc: `${base}/videos`, changefreq: 'weekly', priority: '0.7' },
    { loc: `${base}/gallery`, changefreq: 'weekly', priority: '0.7' },
    { loc: `${base}/links`, changefreq: 'monthly', priority: '0.5' },
    { loc: `${base}/about`, changefreq: 'monthly', priority: '0.6' },
    ...posts.map((p) => ({
      loc: `${base}/posts/${p.slug}`,
      // 改过的文章要让爬虫知道该重抓，所以取更新时间；更新早于发布（定时发布）时取发布时间
      lastmod: new Date(
        Math.max(+new Date(p.updatedAt), p.publishedAt ? +new Date(p.publishedAt) : 0),
      ).toISOString(),
      changefreq: 'weekly',
      priority: '0.8',
    })),
    ...categories.filter((c) => c.postCount > 0).map((c) => ({
      loc: `${base}/categories/${c.slug}`,
      changefreq: 'weekly',
      priority: '0.6',
    })),
    // 空标签页只有一句空状态，收录了也是薄内容
    ...tags.filter((t) => t.postCount > 0).map((t) => ({
      loc: `${base}/tags/${t.slug}`,
      changefreq: 'weekly',
      priority: '0.4',
    })),
    ...albums.map((a) => ({
      loc: `${base}/gallery/${a.slug}`,
      changefreq: 'monthly',
      priority: '0.6',
    })),
  ]

  const body = entries
    .map(
      (e) => `  <url>
    <loc>${e.loc}</loc>${e.lastmod ? `\n    <lastmod>${e.lastmod}</lastmod>` : ''}
    <changefreq>${e.changefreq}</changefreq>
    <priority>${e.priority}</priority>
  </url>`,
    )
    .join('\n')

  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=3600, s-maxage=3600')

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>`
})
