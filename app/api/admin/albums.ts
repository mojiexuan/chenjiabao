import type {
  AdminAlbumDetail,
  AdminAlbumRow,
  AdminPhotoRow,
} from '#shared/types/media'

import { http, request } from '../client'

export const ADMIN_ALBUMS_PATH = '/api/admin/albums'
export const ADMIN_PHOTOS_PATH = '/api/admin/photos'

export type { AdminAlbumDetail, AdminPhotoRow }
export type AdminAlbumSummary = AdminAlbumRow

export type AlbumInput = {
  title: string
  slug?: string
  description?: string
  coverImage?: string
  visible: boolean
  order: number
}

export type AlbumPhotoInput = {
  url: string
  width: number
  height: number
  caption?: string
  location?: string
}

export type PhotoMetaInput = {
  caption?: string
  location?: string
}

export const adminAlbumsApi = {
  path: ADMIN_ALBUMS_PATH,
  list: () => request<AdminAlbumSummary[]>(ADMIN_ALBUMS_PATH),
  detailPath: (id: number | string) => `${ADMIN_ALBUMS_PATH}/${id}`,
  detail: (id: number | string) => request<AdminAlbumDetail>(adminAlbumsApi.detailPath(id)),
  create: (body: AlbumInput) =>
    http.post<{ ok: true; id: number }>(ADMIN_ALBUMS_PATH, body),
  update: (id: number | string, body: AlbumInput) =>
    http.put<{ ok: true }>(adminAlbumsApi.detailPath(id), body),
  remove: (id: number | string) => http.del<{ ok: true }>(adminAlbumsApi.detailPath(id)),

  photosPath: (albumId: number | string) => `${adminAlbumsApi.detailPath(albumId)}/photos`,
  addPhotos: (albumId: number | string, items: AlbumPhotoInput[]) =>
    http.post<{ ok: true; added: number }>(adminAlbumsApi.photosPath(albumId), { items }),
  updatePhoto: (photoId: number, body: PhotoMetaInput) =>
    http.patch<{ ok: true }>(`${ADMIN_PHOTOS_PATH}/${photoId}`, body),
  removePhoto: (photoId: number) =>
    http.del<{ ok: true }>(`${ADMIN_PHOTOS_PATH}/${photoId}`),
}
