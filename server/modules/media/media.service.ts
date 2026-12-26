import { deleteObject, uploadBuffer } from '../../utils/oss'
import { logError } from '../../utils/logger'
import {
  albumExists as albumExistsInDb,
  deleteAlbum as deleteAlbumInDb,
  deleteMediaRecord,
  deletePhoto as deletePhotoInDb,
  getAdminAlbum as getAdminAlbumInDb,
  getAdminAlbums,
  getAdminMedia,
  getAlbumBySlug,
  getAlbumMediaForDelete,
  getAlbums,
  getAllPhotos,
  getMediaRecord,
  getPhotoUrl,
  insertAlbum,
  insertAlbumPhotos,
  insertMediaRecord,
  updateAlbum as updateAlbumInDb,
  updatePhotoMeta as updatePhotoMetaInDb,
} from './media.repository'
import type { AlbumInput, AlbumWriteValues, PhotoInput } from './media.types'
import type { AdminAlbumDetail, AdminAlbumRow, AlbumDetail, AlbumSummary, MediaList } from './media.vo'

export function listAlbums(): Promise<AlbumSummary[]> {
  return getAlbums()
}

export async function getGallery() {
  const [albums, photos] = await Promise.all([listAlbums(), getAllPhotos(48)])
  return { albums, photos }
}

export function getAlbum(slug: string): Promise<AlbumDetail | null> {
  return getAlbumBySlug(slug)
}

export function listAdminAlbums(): Promise<AdminAlbumRow[]> {
  return getAdminAlbums()
}

export function getAdminAlbum(id: number): Promise<AdminAlbumDetail | null> {
  return getAdminAlbumInDb(id)
}

export function listAdminMedia({ page, limit }: { page: number; limit: number }): Promise<MediaList> {
  return getAdminMedia({ limit, offset: (page - 1) * limit })
}

async function deleteOssObjects(urls: Array<string | null | undefined>) {
  const unique = [...new Set(urls.filter((url): url is string => Boolean(url)))]
  const results = await Promise.allSettled(unique.map((url) => deleteObject(url)))
  for (const result of results) {
    if (result.status === 'rejected') logError('media', '删除对象失败', result.reason)
  }
}

/**
 * 写入时把空串收成 null：表单里「没填」是空串，库里「没有」是 null，
 * 前台判断 v-if 只认一种就够了。
 */
function albumValues(input: AlbumInput, slug: string): AlbumWriteValues {
  return {
    title: input.title,
    slug,
    description: input.description || null,
    coverImage: input.coverImage || null,
    visible: input.visible,
    order: input.order,
  }
}

export async function createAlbum(input: AlbumInput, slug: string) {
  return insertAlbum(albumValues(input, slug))
}

export async function updateAlbum(id: number, input: AlbumInput, slug: string) {
  await updateAlbumInDb(id, albumValues(input, slug))
}

/** 删相册时把封面和照片对象一起从 OSS 回收；回收失败只记日志 */
export async function deleteAlbum(id: number) {
  const media = await getAlbumMediaForDelete(id)
  await deleteAlbumInDb(id)
  await deleteOssObjects([media?.coverImage, ...(media?.urls ?? [])])
}

export async function albumExists(id: number) {
  return albumExistsInDb(id)
}

export async function addAlbumPhotos(albumId: number, items: PhotoInput[]) {
  await insertAlbumPhotos(albumId, items)
}

export async function updatePhotoMeta(
  id: number,
  meta: { caption?: string; location?: string },
) {
  await updatePhotoMetaInDb(id, meta)
}

export async function deletePhoto(id: number) {
  const url = await getPhotoUrl(id)
  await deletePhotoInDb(id)
  await deleteOssObjects([url])
}

/**
 * 媒体库删除：存储删失败也要清掉记录，避免列表里留死链。
 * 返回是否命中，命不中由接口层报 404。
 */
export async function deleteMedia(id: number): Promise<boolean> {
  const row = await getMediaRecord(id)
  if (!row) return false

  try {
    await deleteObject(row.key)
  } catch (err) {
    logError('media', '删除对象失败', err)
  }

  await deleteMediaRecord(id)
  return true
}

/** 文件先传到 OSS，再补一条媒体库记录；尺寸由前端读取后回传。 */
export async function storeUploadedMedia(params: {
  buffer: Buffer
  filename: string
  contentType: string
  width: number | null
  height: number | null
}): Promise<{ url: string; key: string }> {
  const { url, key } = await uploadBuffer({
    buffer: params.buffer,
    filename: params.filename,
    contentType: params.contentType,
  })

  try {
    await insertMediaRecord({
      url,
      key,
      filename: params.filename.slice(0, 255),
      mimeType: params.contentType,
      size: params.buffer.length,
      width: params.width,
      height: params.height,
    })
  } catch (error) {
    // 记录写失败就回收刚上传的对象，避免 OSS 留孤儿
    await deleteObject(key).catch(() => {})
    throw error
  }

  return { url, key }
}
