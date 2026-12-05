import type { z } from 'zod'

import type { albumInputSchema, photoInputSchema } from '#shared/schemas/content'

export type AlbumInput = z.infer<typeof albumInputSchema>
export type PhotoInput = z.infer<typeof photoInputSchema>

/** 可直接写库的相册字段。空串收成 null 的归一化在 service 完成。 */
export type AlbumWriteValues = {
  title: string
  slug: string
  description: string | null
  coverImage: string | null
  visible: boolean
  order: number
}

/** 媒体库记录的可写字段。 */
export type MediaRecordValues = {
  url: string
  key: string
  filename: string
  mimeType: string
  size: number
  width: number | null
  height: number | null
}
