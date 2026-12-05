import { z } from 'zod'

import { bulkPostAction } from '~~/server/modules/posts/posts.service'

/*
 * 放在 /api/admin/bulk/ 而不是 /api/admin/posts/batch —— 后者虽然更 REST，
 * 但 `batch` 这个字面段会被 useFetch 的 `/api/admin/posts/${string}` 模板匹配到，
 * 而它只有 POST 没有 GET，类型联合起来就把 /api/admin/posts/[id] 的返回塌成 {}。
 * 编辑页那个动态 useFetch 会因此丢掉全部字段类型。
 */
const schema = z.object({
  ids: idListSchema,
  action: z.enum(['delete', 'publish', 'draft', 'feature', 'unfeature'], {
    message: '不支持这个操作',
  }),
})

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const { ids, action } = await validateBody(event, schema)

  await bulkPostAction(ids, action)

  return { ok: true, affected: ids.length }
})
