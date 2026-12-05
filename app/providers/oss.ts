import type { ProviderGetImage } from '@nuxt/image'

/**
 * 阿里云 OSS 图片处理：给自己上传的图拼 `x-oss-process`，按 srcset 要的宽度缩放并转 WebP。
 *
 * 只处理我们自己的上传（路径里带 OSS_KEY_PREFIX）。外链图（友链头像、演示数据的 picsum）
 * 原样返回 —— 给别人的地址拼参数要么被忽略，要么直接 400。
 * GIF 缩放会丢帧，SVG 本来就是矢量，也原样返回。
 *
 * 不用 @nuxt/image 自带的 aliyun provider：它拼的是 CDN 的 `image_process` 参数，
 * 而且会把相对路径接到站点域名上，对 OSS 直链不适用。
 */
const OWN_UPLOAD = '/chenjiabao/blog/'
const SKIP_EXT = /\.(gif|svg)(\?|$)/i

export const getImage: ProviderGetImage = (src, { modifiers = {} }) => {
  const { enabled } = useRuntimeConfig().public.ossImage
  if (!enabled || !src.includes(OWN_UPLOAD) || SKIP_EXT.test(src) || src.includes('x-oss-process')) {
    return { url: src }
  }

  const ops: string[] = []
  const w = Number(modifiers.width) || 0
  const h = Number(modifiers.height) || 0
  // limit_1：原图比目标小时不放大，免得小图被拉糊还变大
  if (w || h) ops.push(`resize,${[w && `w_${w}`, h && `h_${h}`, 'm_lfit', 'limit_1'].filter(Boolean).join(',')}`)
  ops.push(`quality,q_${Number(modifiers.quality) || 80}`)
  ops.push(`format,${modifiers.format && modifiers.format !== 'auto' ? modifiers.format : 'webp'}`)

  const sep = src.includes('?') ? '&' : '?'
  return { url: `${src}${sep}x-oss-process=image/${ops.join('/')}` }
}
