import { getPosts } from '~~/server/modules/posts/posts.repository'

export default defineEventHandler(async (event) => {
  const [settings, base, { items }] = await Promise.all([
    getSettings(),
    resolveSiteUrl(),
    getPosts({ perPage: 50, withTotal: false }),
  ])

  setHeader(event, 'cache-control', 'public, max-age=3600, s-maxage=3600')

  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: settings.siteName,
    home_page_url: base,
    feed_url: `${base}/feed.json`,
    description: settings.siteDescription,
    language: 'zh-CN',
    authors: [{ name: settings.authorName || settings.siteName, url: base }],
    items: items.map((p) => ({
      id: `${base}/posts/${p.slug}`,
      url: `${base}/posts/${p.slug}`,
      title: p.title,
      summary: p.excerpt ?? undefined,
      image: p.coverImage ?? undefined,
      date_published: p.publishedAt,
      tags: p.category ? [p.category.name] : undefined,
    })),
  }
})
