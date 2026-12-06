import { getApprovedComments } from '~~/server/modules/comments/comments.repository'
import {
  getAdjacentPosts,
  getPostBySlug,
  getRelatedPosts,
  incrementViews,
} from '~~/server/modules/posts/posts.repository'

export default defineEventHandler(async (event) => {
  const slug = requireStringParam(event, 'slug')

  const post = await getPostBySlug(slug)
  if (!post) throw createError({ statusCode: 404, statusMessage: '文章不存在' })

  const [{ html, toc }, comments, related, adjacent] = await Promise.all([
    renderPost(post),
    // 首屏只带第一页评论，其余由 /api/posts/[slug]/comments 滚动加载
    getApprovedComments(post.id, { page: 1 }),
    getRelatedPosts(post.id, post.categoryId, 3),
    getAdjacentPosts(post.publishedAt),
  ])

  // 同一 IP 对同一篇文章 24 小时只计一次，响应发出后异步处理
  event.waitUntil(
    (async () => {
      const fresh = await checkRateLimit(
        `view:${post.id}:${clientIpHash(event)}`,
        1,
        24 * 60 * 60_000,
      )
      if (fresh) await incrementViews(post.id)
    })().catch(() => {}),
  )

  // 正文已经渲染成 html，原文不再下发；categoryId 只是服务端查相关文章用的
  const { content, categoryId, ...rest } = post
  return { post: rest, html, toc, comments, related, adjacent }
})
