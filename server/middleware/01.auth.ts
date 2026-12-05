/**
 * 会话解析。每个请求只查一次库，结果挂到 event.context 供后续复用。
 *
 * 文件名带序号是为了保证在 02.guard 之前执行 —— Nitro 按文件名排序加载中间件。
 */
export default defineEventHandler(async (event) => {
  // 静态资源和 SSR 页面渲染用不到会话，跳过省一次查询
  if (!event.path.startsWith('/api/')) return

  event.context.user = await resolveSession(event)
})
