/**
 * 会话解析。每个请求只查一次库，结果挂到 event.context 供后续复用。
 *
 * 文件名带序号是为了保证在 02.guard 之前执行 —— Nitro 按文件名排序加载中间件。
 */
export default defineEventHandler(async (event) => {
  const isApi = event.path.startsWith('/api/')

  // 页面渲染要带上当前用户（页头、/me 的 route middleware 都依赖）。
  // 只处理文档请求：静态资源也会带 Cookie，没必要为每个 js/css 查一次会话。
  if (!isApi) {
    const accept = getHeader(event, 'accept') ?? ''
    if (!accept.includes('text/html')) return
  }

  event.context.user = await resolveSession(event)
})
