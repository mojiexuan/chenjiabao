import type { AlbumDetail, AlbumSummary, PhotoItem } from '#shared/types/media'

import { request } from './client'

export const GALLERY_PATH = '/api/gallery'

/** 相册卡片：列表只要封面和照片数。 */
export type GalleryAlbumSummary = AlbumSummary

/** 照片墙 / 灯箱。blurDataUrl 不下发。 */
export type GalleryPhoto = PhotoItem

/** 影像首页：相册列表 + 最近照片。 */
export type GalleryIndex = {
  albums: GalleryAlbumSummary[]
  photos: GalleryPhoto[]
}

/** 相册详情：相册元信息 + 全部照片。 */
export type GalleryAlbumDetail = AlbumDetail

export const galleryApi = {
  path: GALLERY_PATH,
  index: () => request<GalleryIndex>(GALLERY_PATH),
  detailPath: (slug: string) => `${GALLERY_PATH}/${encodeURIComponent(slug)}`,
  detail: (slug: string) => request<GalleryAlbumDetail>(galleryApi.detailPath(slug)),
}
