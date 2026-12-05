import type { VideoProvider } from '#shared/enums/video'

/** 视频的可写字段。slug 由接口层算好传进来，publishedAt 只在新建时写。 */
export type VideoFields = {
  title: string
  slug: string
  description: string | null
  provider: VideoProvider
  videoUrl: string
  thumbnail: string | null
  duration: number | null
  visible: boolean
  order: number
}

export type VideoCreateValues = VideoFields & {
  publishedAt: Date
}
