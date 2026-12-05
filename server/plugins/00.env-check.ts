/**
 * 启动时校验环境变量。
 *
 * 序号前缀让它先于其他插件跑：配置不全就在这里失败，
 * 而不是等某个请求打到缺配置的代码路径才报一个看不懂的错。
 *
 * 开发环境只警告不退出 —— 刚 clone 下来还没填 .env 时，
 * 希望 dev server 能起来并把缺什么打在终端里，而不是直接崩掉。
 * 生产环境必须退出：带着空 pepper 跑起来比起不来更危险。
 */
export default defineNitroPlugin(() => {
  try {
    checkEnv()
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    /*
     * 这里必须直接读 process.env，不能用 env.ts 的 isProduction() ——
     * 校验刚失败，再调那边的访问器会二次抛错，把原始错因盖掉。
     */
    if (process.env.NODE_ENV === 'production') {
      console.error(`\n[env] ${message}\n`)
      throw err
    }
    console.warn(`\n[env] ${message}\n[env] 开发环境继续启动，但相关功能会不可用。\n`)
  }
})
