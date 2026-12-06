import { logError, logWarn } from '../utils/logger'

/** 启动时校验环境变量。开发环境只警告，生产环境直接退出。 */
export default defineNitroPlugin(() => {
  try {
    checkEnv()
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (process.env.NODE_ENV === 'production') {
      logError('env', message)
      throw err
    }
    logWarn('env', `${message}\n开发环境继续启动，相关功能可能不可用。`)
  }
})
