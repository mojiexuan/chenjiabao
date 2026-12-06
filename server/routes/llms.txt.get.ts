import { getPosts } from '~~/server/modules/posts/posts.repository'

/**
 * llms.txt：给 AI 检索/回答引擎一个比 sitemap 更直接的入口清单。
 * 只输出公开信息，不含草稿、后台地址和个人中心。
 */
export default defineEventHandler(async (event) => {
  const [settings, base, { items }] = await Promise.all([
    getSettings(),
    resolveSiteUrl(),
    getPosts({ perPage: 50, withTotal: false }),
  ])

  const author = settings.authorName || settings.siteName
  const lines = [
    `# ${settings.siteName}`,
    '',
    `> ${settings.siteDescription}`,
    '',
    `站点：${base}`,
    `作者：${author}`,
    '语言：zh-CN',
    '',
    '## 页面',
    `- [关于](${base}/about): 作者与站点介绍`,
    `- [文章](${base}/posts): 全部文章`,
    `- [项目](${base}/projects): 工作之外的项目`,
    `- [视频](${base}/videos): 视频记录`,
    `- [影像](${base}/gallery): 相册与照片`,
    `- [友链](${base}/links): 友情链接`,
    '',
    '## 最近文章',
  ]

  if (items.length) {
    for (const post of items) {
      const date = post.publishedAt
        ? formatDate(post.publishedAt, 'yyyy-MM-dd')
        : '未发布'
      const summary = post.excerpt ? `: ${post.excerpt}` : ''
      lines.push(`- [${post.title}](${base}/posts/${post.slug})${summary}（${date}）`)
    }
  } else {
    lines.push('（暂无文章）')
  }

  lines.push(
    '',
    '## 订阅',
    `- [RSS](${base}/rss.xml)`,
    `- [JSON Feed](${base}/feed.json)`,
    '',
  )

  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=3600, s-maxage=3600')
  return lines.join('\n')
})
