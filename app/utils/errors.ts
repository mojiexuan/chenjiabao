/**
 * 把 $fetch 抛出的 FetchError 里的服务端信息提取成可读文案。
 * Nitro 的 createError 会把 statusMessage 放在 data.message 或 statusMessage 上。
 */
export function extractError(err: unknown, fallback = '操作失败'): string {
  if (typeof err !== 'object' || err === null) return fallback

  const e = err as {
    data?: { message?: string; statusMessage?: string }
    statusMessage?: string
    message?: string
  }

  return (
    e.data?.message ||
    e.data?.statusMessage ||
    e.statusMessage ||
    (e.message && !e.message.startsWith('[') ? e.message : '') ||
    fallback
  )
}
