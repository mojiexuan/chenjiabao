import { getEnv } from '../utils/env'
import { logError, logWarn } from '../utils/logger'

/** 启动时校验环境变量。开发环境只警告，生产环境直接退出。 */
export default defineNitroPlugin(() => {
  try {
    checkEnv()
    if (process.env.NODE_ENV === 'production' && !getEnv().ADMIN_EMAIL) {
      throw new Error('生产环境必须设置 ADMIN_EMAIL，否则无法确定谁可以成为超管')
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (process.env.NODE_ENV === 'production') {
      logError('env', message)
      throw err
    }
    logWarn('env', `${message}\n开发环境继续启动，相关功能可能不可用。`)
  }
})
