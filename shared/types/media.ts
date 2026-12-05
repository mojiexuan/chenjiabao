/** 公开相册列表项：带照片数，影像页和站点地图共用。 */
export type AlbumSummary = {
  id: number
  slug: string
  title: string
  description: string | null
  coverImage: string | null
  photoCount: number
}

/** 照片墙和灯箱用到的字段。blurDataUrl 只给后台，不对外下发。 */
export type PhotoItem = {
  id: number
  url: string
  width: number
  height: number
  caption: string | null
  location: string | null
  takenAt: string | Date | null
}

/** 公开相册详情。 */
export type AlbumDetail = {
  id: number
  slug: string
  title: string
  description: string | null
  coverImage: string | null
  photos: PhotoItem[]
}

/** 后台相册行：带 visible/order，编辑表单要回填。 */
export type AdminAlbumRow = AlbumSummary & {
  visible: boolean
  order: number
}

/** 后台相册里的照片：完整字段，编辑弹窗要回填。 */
export type AdminPhotoRow = PhotoItem & {
  albumId: number | null
  blurDataUrl: string | null
  order: number
  createdAt: string | Date
}

/** 后台相册详情。 */
export type AdminAlbumDetail = {
  id: number
  slug: string
  title: string
  description: string | null
  coverImage: string | null
  visible: boolean
  order: number
  createdAt: string | Date
  photos: AdminPhotoRow[]
}

/** 媒体库记录。 */
export type MediaRecord = {
  id: number
  url: string
  key: string
  filename: string
  mimeType: string
  size: number
  width: number | null
  height: number | null
  createdAt: string | Date
}

export type MediaList = {
  items: MediaRecord[]
  total: number
}
