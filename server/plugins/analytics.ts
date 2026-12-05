/**
 * 把后台配的统计代码注入前台页面 </body> 前。
 *
 * 这是原样注入的 HTML 片段（第三方统计商都是给一段 <script>），
 * 只有超管能写入，且不注入 /admin 与接口路径。
 */
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', async (html, { event }) => {
    const path = event.path || ''
    if (path.startsWith('/admin') || path.startsWith('/api')) return

    try {
      const { analyticsScript } = await getSettings()
      if (analyticsScript.trim()) html.bodyAppend.push(analyticsScript)
    } catch {
      // 取不到设置就不注入，不影响页面渲染
    }
  })
})
