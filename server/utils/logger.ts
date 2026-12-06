/** 服务端日志分级：生产只保留 warn/error，info 只在开发输出。 */
const isProduction = process.env.NODE_ENV === 'production'

function prefix(scope: string, message: string) {
  return `[${scope}] ${message}`
}

export function logInfo(scope: string, message: string) {
  if (!isProduction) console.log(prefix(scope, message))
}

export function logWarn(scope: string, message: string) {
  console.warn(prefix(scope, message))
}

/** 生产不打印原始错误对象，避免把收件人、对象 key 等带进日志 */
export function logError(scope: string, message: string, error?: unknown) {
  console.error(prefix(scope, message))
  if (!isProduction && error) console.error(error)
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
