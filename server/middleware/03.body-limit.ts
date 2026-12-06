const DEFAULT_LIMIT = 2 * 1024 * 1024

/** 上传接口单独放宽；其余 JSON 接口限制在 2MB。 */
function limitFor(path: string): number {
  if (path.startsWith('/api/admin/upload')) return 52 * 1024 * 1024
  if (path.startsWith('/api/me/avatar')) return 3 * 1024 * 1024
  return DEFAULT_LIMIT
}

export default defineEventHandler((event) => {
  if (!event.path.startsWith('/api/') || ['GET', 'HEAD', 'OPTIONS'].includes(event.method)) return

  // 没有 Content-Length 时无法在执行前判断大小；直接拒绝分块请求，
  // 避免用一个无上限的流绕过下面的检查。
  if (/\bchunked\b/i.test(getHeader(event, 'transfer-encoding') ?? '')) {
    throw createError({ statusCode: 411, statusMessage: '请求必须携带 Content-Length' })
  }

  const raw = getHeader(event, 'content-length')
  if (!raw) return

  const length = Number(raw)
  if (Number.isFinite(length) && length > limitFor(event.path)) {
    throw createError({ statusCode: 413, statusMessage: '请求体过大' })
  }
})
