import { randomBytes } from 'node:crypto'

const isProduction = process.env.NODE_ENV === 'production'

/**
 * 基础安全头 + 生产环境 CSP。
 *
 * 内联脚本（主题初始化、Nuxt payload、后台统计代码）在 render:html 阶段补 nonce；
 * 开发环境不启用 CSP，避免 Vite HMR 的内联脚本被拦截。
 */
export default defineEventHandler((event) => {
  setHeader(event, 'x-content-type-options', 'nosniff')
  setHeader(event, 'x-frame-options', 'SAMEORIGIN')
  setHeader(event, 'referrer-policy', 'strict-origin-when-cross-origin')
  setHeader(event, 'permissions-policy', 'camera=(), microphone=(), geolocation=()')

  if (!isProduction) return

  const nonce = randomBytes(16).toString('base64')
  event.context.cspNonce = nonce
  setHeader(
    event,
    'content-security-policy',
    [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'self'",
      "form-action 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.cn",
      "font-src 'self' data: https://fonts.gstatic.cn",
      "img-src 'self' data: blob: https:",
      "media-src 'self' https:",
      "connect-src 'self' https:",
      "frame-src https:",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
    ].join('; '),
  )
})
