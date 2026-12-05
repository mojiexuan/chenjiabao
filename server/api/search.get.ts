import { z } from 'zod'

import { searchContent } from '~~/server/modules/search/search.service'

const query = z.object({
  q: z.string().trim().max(60).default(''),
})

/** 命令面板用的跨类型搜索。查询本身在 searchContent 里 */
export default defineEventHandler(async (event) => {
  const { q } = validateQuery(event, query)
  if (q.length < 1) return { posts: [], videos: [], albums: [] }

  const ipHash = clientIpHash(event)
  // 搜索是几条 ilike 全表扫，别让人拿去当压测入口
  if (!(await checkRateLimit(`search:${ipHash}`, 40, 60_000))) {
    throw createError({ statusCode: 429, statusMessage: '搜索太频繁了，稍后再试' })
  }

  setHeader(event, 'cache-control', 'no-store')
  return searchContent(q)
})
