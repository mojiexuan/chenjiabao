import { addCspNonce } from '../utils/csp'

/**
 * 把后台配的统计代码注入前台页面 </body> 前。
 *
 * 只有超管能写入，且不注入 /admin 与接口路径。
 */
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', async (html, { event }) => {
    const path = event.path || ''
    if (path.startsWith('/admin') || path.startsWith('/api')) return

    try {
      const { analyticsScript } = await getSettings()
      if (!analyticsScript.trim()) return
      const nonce = event.context.cspNonce
      html.bodyAppend.push(nonce ? addCspNonce(analyticsScript, nonce) : analyticsScript)
    } catch {
      // 取不到设置就不注入，不影响页面渲染
    }
  })
})
