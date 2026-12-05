/**
 * 卡片封面的低清占位图。
 *
 * 只对自己上传到 OSS 的图拼缩略参数：外链图（外部图床、YouTube 封面）拼了会 400，
 * GIF/SVG 也不适合再处理。拿不到低清图时返回 null，组件会退回纸面首字兜底。
 */
export function blurThumb(src: string | null | undefined, width = 24): string | null {
  if (!src) return null

  const { enabled } = useRuntimeConfig().public.ossImage
  const ownUpload = src.includes('/chenjiabao/blog/')
  const skip = /\.(gif|svg)(\?|$)/i.test(src) || src.includes('x-oss-process')

  if (!enabled || !ownUpload || skip) return null

  const sep = src.includes('?') ? '&' : '?'
  return `${src}${sep}x-oss-process=image/resize,w_${width},m_lfit,limit_1/quality,q_30/format,webp`
}
