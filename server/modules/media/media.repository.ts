import { and, count, desc, eq } from 'drizzle-orm'

import type {
  AdminAlbumDetail,
  AdminAlbumRow,
  AlbumDetail,
  AlbumSummary,
  MediaList,
  MediaRecord,
  PhotoItem,
} from '#shared/types/media'

import { db } from '../../db'
import { albums, media, photos } from '../../db/schema'
import type { AlbumWriteValues, MediaRecordValues, PhotoInput } from './media.types'

/* --------------------------------- 公开相册 -------------------------------- */

export async function getAlbums(): Promise<AlbumSummary[]> {
  return db
    .select({
      id: albums.id,
      slug: albums.slug,
      title: albums.title,
      description: albums.description,
      coverImage: albums.coverImage,
      photoCount: count(photos.id),
    })
    .from(albums)
    .leftJoin(photos, eq(photos.albumId, albums.id))
    .where(eq(albums.visible, true))
    .groupBy(albums.id)
    .orderBy(albums.order, desc(albums.createdAt))
}

/**
 * 照片墙和灯箱用到的字段。blurDataUrl 是一段 base64，几十张照片能多出上百 KB，
 * 前端目前没用它，就不往外送。
 */
const PHOTO_SELECTION = {
  id: photos.id,
  url: photos.url,
  width: photos.width,
  height: photos.height,
  caption: photos.caption,
  location: photos.location,
  takenAt: photos.takenAt,
}

export async function getAlbumBySlug(slug: string): Promise<AlbumDetail | null> {
  const [album] = await db
    .select({
      id: albums.id,
      slug: albums.slug,
      title: albums.title,
      description: albums.description,
      coverImage: albums.coverImage,
    })
    .from(albums)
    .where(and(eq(albums.slug, slug), eq(albums.visible, true)))
    .limit(1)
  if (!album) return null

  const list = await db
    .select(PHOTO_SELECTION)
    .from(photos)
    .where(eq(photos.albumId, album.id))
    .orderBy(photos.order, desc(photos.takenAt))
  return { ...album, photos: list }
}

/** 影像页的「全部照片」。和 getSiteStats 同一口径：隐藏相册里的照片不出现 */
export async function getAllPhotos(limit = 48): Promise<PhotoItem[]> {
  return db
    .select(PHOTO_SELECTION)
    .from(photos)
    .innerJoin(albums, eq(albums.id, photos.albumId))
    .where(eq(albums.visible, true))
    .orderBy(desc(photos.takenAt), desc(photos.id))
    .limit(limit)
}

/* --------------------------------- 后台相册 -------------------------------- */

export async function getAdminAlbums(): Promise<AdminAlbumRow[]> {
  return db
    .select({
      id: albums.id,
      slug: albums.slug,
      title: albums.title,
      description: albums.description,
      coverImage: albums.coverImage,
      visible: albums.visible,
      order: albums.order,
      photoCount: count(photos.id),
    })
    .from(albums)
    .leftJoin(photos, eq(photos.albumId, albums.id))
    .groupBy(albums.id)
    .orderBy(albums.order, desc(albums.createdAt))
}

export async function getAdminAlbum(id: number): Promise<AdminAlbumDetail | null> {
  const [album] = await db.select().from(albums).where(eq(albums.id, id)).limit(1)
  if (!album) return null

  const list = await db
    .select()
    .from(photos)
    .where(eq(photos.albumId, id))
    .orderBy(photos.order, desc(photos.id))
  return { ...album, photos: list }
}

export async function albumExists(id: number) {
  const [album] = await db.select({ id: albums.id }).from(albums).where(eq(albums.id, id)).limit(1)
  return !!album
}

export async function insertAlbum(values: AlbumWriteValues) {
  const [row] = await db.insert(albums).values(values).returning({ id: albums.id })
  return row!.id
}

export async function updateAlbum(id: number, values: AlbumWriteValues) {
  await db.update(albums).set(values).where(eq(albums.id, id))
}

export async function deleteAlbum(id: number) {
  // photos 有级联删除，相册删掉照片记录一起走
  await db.delete(albums).where(eq(albums.id, id))
}

/** 删除前收集 OSS 对象；相册封面和照片可能指向同一对象，由调用方去重 */
export async function getAlbumMediaForDelete(id: number): Promise<{
  coverImage: string | null
  urls: string[]
} | null> {
  const [album] = await db
    .select({ coverImage: albums.coverImage })
    .from(albums)
    .where(eq(albums.id, id))
    .limit(1)
  if (!album) return null

  const rows = await db.select({ url: photos.url }).from(photos).where(eq(photos.albumId, id))
  return { coverImage: album.coverImage, urls: rows.map((row) => row.url) }
}

export async function insertAlbumPhotos(albumId: number, items: PhotoInput[]) {
  // 接在现有照片后面排序
  const [existing] = await db
    .select({ n: count() })
    .from(photos)
    .where(eq(photos.albumId, albumId))
  const offset = existing?.n ?? 0

  await db.insert(photos).values(
    items.map((p, i) => ({
      albumId,
      url: p.url,
      width: p.width,
      height: p.height,
      caption: p.caption || null,
      location: p.location || null,
      order: offset + i,
    })),
  )
}

export async function updatePhotoMeta(
  id: number,
  meta: { caption?: string; location?: string },
) {
  const patch: { caption?: string | null; location?: string | null } = {}
  if (meta.caption !== undefined) patch.caption = meta.caption.trim() || null
  if (meta.location !== undefined) patch.location = meta.location.trim() || null
  if (!Object.keys(patch).length) return

  await db.update(photos).set(patch).where(eq(photos.id, id))
}

export async function deletePhoto(id: number) {
  await db.delete(photos).where(eq(photos.id, id))
}

/** 删除照片前取 OSS 地址 */
export async function getPhotoUrl(id: number): Promise<string | null> {
  const [row] = await db.select({ url: photos.url }).from(photos).where(eq(photos.id, id)).limit(1)
  return row?.url ?? null
}

/* --------------------------------- 媒体库 --------------------------------- */

export async function getAdminMedia(opts?: { limit?: number; offset?: number }): Promise<MediaList> {
  const { limit = 120, offset = 0 } = opts ?? {}
  const [items, totalRows] = await Promise.all([
    db.select().from(media).orderBy(desc(media.createdAt)).limit(limit).offset(offset),
    db.select({ n: count() }).from(media),
  ])
  return { items, total: totalRows[0]?.n ?? 0 }
}

export async function insertMediaRecord(values: MediaRecordValues) {
  await db.insert(media).values(values)
}

export async function getMediaRecord(id: number): Promise<MediaRecord | null> {
  const [row] = await db.select().from(media).where(eq(media.id, id)).limit(1)
  return row ?? null
}

export async function deleteMediaRecord(id: number) {
  await db.delete(media).where(eq(media.id, id))
}
