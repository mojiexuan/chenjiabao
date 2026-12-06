import { getPostBySlug } from '~~/server/modules/posts/posts.repository'

/**
 * 文章导出：给「复制 Markdown」和「复制给 LLM」共用。
 * 只导出已发布且到点的文章，草稿和不存在都返回 404。
 */
export default defineEventHandler(async (event) => {
  const slug = requireStringParam(event, 'slug')

  const [post, settings, base] = await Promise.all([
    getPostBySlug(slug),
    getSettings(),
    resolveSiteUrl(),
  ])
  if (!post) throw createError({ statusCode: 404, statusMessage: '文章不存在' })

  const url = `${base}/posts/${post.slug}`
  const author = settings.authorName || settings.siteName
  const meta = [
    `- 作者：${author}`,
    post.publishedAt ? `- 发布：${formatDate(post.publishedAt, 'yyyy-MM-dd')}` : null,
    `- 更新：${formatDate(post.updatedAt, 'yyyy-MM-dd')}`,
    post.category ? `- 分类：${post.category.name}` : null,
    post.tags.length ? `- 标签：${post.tags.map((tag) => tag.name).join('、')}` : null,
    `- 原文：${url}`,
  ].filter(Boolean)

  const excerpt = post.excerpt ? `> ${post.excerpt}\n\n` : ''
  const markdown = `# ${post.title}\n\n${excerpt}${meta.join('\n')}\n\n---\n\n${post.content}\n`
  const llm = `# ${post.title}\n\n${meta.join('\n')}\n\n## 摘要\n${post.excerpt || '（无摘要）'}\n\n## 正文\n\n${post.content}\n`

  setHeader(event, 'cache-control', 'public, max-age=300')
  return { markdown, llm }
})
