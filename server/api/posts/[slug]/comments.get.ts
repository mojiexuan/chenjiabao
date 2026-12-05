import { z } from 'zod'

import { paginationSchema } from '#shared/schemas/common'
import { getApprovedComments } from '~~/server/modules/comments/comments.repository'
import { getPostIdBySlug } from '~~/server/modules/posts/posts.repository'

/**
 * 分页取某篇文章的评论。滚动加载和「加载更多」都打这个。
 *
 * 走 slug 而不是 postId：前端手上有 slug，且这样能顺便验证文章是否可见 ——
 * 草稿和定时未到的文章不该能通过评论接口探测出存在。
 */
const querySchema = paginationSchema.extend({
  limit: z.coerce.number().int().min(1).max(50).default(10),
})

export default defineEventHandler(async (event) => {
  const slug = requireStringParam(event, 'slug')
  const { page, limit } = validateQuery(event, querySchema)

  const post = await getPostIdBySlug(slug)
  if (!post) throw createError({ statusCode: 404, statusMessage: '文章不存在' })

  return getApprovedComments(post.id, { page, perPage: limit })
})
