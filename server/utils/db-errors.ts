/**
 * Postgres 唯一索引冲突（23505）。
 * 写操作的接口层用它把「slug/name 重复」翻译成 409，而不是 500。
 */
export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown }).code
  return code === '23505'
}
