import type { VideoProvider } from '../enums/video'

export type { VideoProvider }

/**
 * 从各种形态的视频地址里抽出播放所需的 ID。
 * B站支持 BV 号 / av 号 / 完整链接，YouTube 支持 watch / youtu.be / embed。
 */
export function parseVideoId(provider: VideoProvider, url: string): string | null {
  if (provider === 'self') return url

  if (provider === 'bilibili') {
    const bv = url.match(/BV[a-zA-Z0-9]{10}/)
    if (bv) return bv[0]
    const av = url.match(/(?:av|aid=)(\d+)/i)
    if (av?.[1]) return `av${av[1]}`
    return null
  }

  const yt = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/,
  )
  if (yt?.[1]) return yt[1]
  return /^[\w-]{11}$/.test(url) ? url : null
}

export function embedUrl(provider: VideoProvider, url: string): string | null {
  const id = parseVideoId(provider, url)
  if (!id) return null

  if (provider === 'bilibili') {
    const param = id.startsWith('BV') ? `bvid=${id}` : `aid=${id.slice(2)}`
    return `https://player.bilibili.com/player.html?${param}&autoplay=1&high_quality=1&danmaku=0`
  }
  if (provider === 'youtube') {
    return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`
  }
  return url
}

export const PROVIDER_LABELS: Record<VideoProvider, string> = {
  bilibili: '哔哩哔哩',
  youtube: 'YouTube',
  self: '自托管',
}
