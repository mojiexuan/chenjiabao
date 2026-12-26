import { getPostDetail, recordPostView } from '~~/server/modules/posts/posts.service'

export default defineEventHandler(async (event) => {
  const slug = requireStringParam(event, 'slug')
  const detail = await getPostDetail(slug)
  if (!detail) throw createError({ statusCode: 404, statusMessage: '文章不存在' })

  // 阅读计数在后台处理，失败不影响阅读。
  event.waitUntil(recordPostView(detail.post.id, clientIpHash(event)).catch(() => {}))
  return detail
})
