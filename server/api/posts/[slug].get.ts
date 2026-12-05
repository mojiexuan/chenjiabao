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

  // 响应发出后再累加阅读量，不阻塞渲染
  event.waitUntil(incrementViews(post.id))

  // 正文已经渲染成 html，原文不再下发；categoryId 只是服务端查相关文章用的
  const { content, categoryId, ...rest } = post
  return { post: rest, html, toc, comments, related, adjacent }
})
