import type { VideoProvider } from '../enums/video'

/** 前台视频项。只列可见视频，按后台排序。 */
export type VideoItem = {
  id: number
  slug: string
  title: string
  description: string | null
  provider: VideoProvider
  videoUrl: string
  thumbnail: string | null
  duration: number | null
  publishedAt: string | Date | null
}

/** 后台视频行：完整字段，编辑表单要回填 visible/order。 */
export type AdminVideoRow = VideoItem & {
  visible: boolean
  order: number
  createdAt: string | Date
}
