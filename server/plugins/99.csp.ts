import { addCspNonce } from '../utils/csp'

/** 渲染结果完成后给所有内联/外链脚本补 nonce，配合响应头的 CSP。 */
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html, { event }) => {
    const nonce = event.context.cspNonce
    if (!nonce) return

    const add = (chunk: string) => addCspNonce(chunk, nonce)
    html.head = html.head.map(add)
    html.bodyPrepend = html.bodyPrepend.map(add)
    html.bodyAppend = html.bodyAppend.map(add)
  })
})
