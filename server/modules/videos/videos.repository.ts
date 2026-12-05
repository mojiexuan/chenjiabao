import { desc, eq } from 'drizzle-orm'

import type { AdminVideoRow, VideoItem } from '#shared/types/video'

import { db } from '../../db'
import { videos } from '../../db/schema'
import type { VideoCreateValues, VideoFields } from './videos.types'

export async function getVideos(): Promise<VideoItem[]> {
  return db
    .select({
      id: videos.id,
      slug: videos.slug,
      title: videos.title,
      description: videos.description,
      provider: videos.provider,
      videoUrl: videos.videoUrl,
      thumbnail: videos.thumbnail,
      duration: videos.duration,
      publishedAt: videos.publishedAt,
    })
    .from(videos)
    .where(eq(videos.visible, true))
    .orderBy(videos.order, desc(videos.publishedAt))
}

export async function getAdminVideos(): Promise<AdminVideoRow[]> {
  return db.select().from(videos).orderBy(videos.order, desc(videos.createdAt))
}

export async function insertVideo(values: VideoCreateValues) {
  const [row] = await db.insert(videos).values(values).returning({ id: videos.id })
  return row!.id
}

export async function updateVideo(id: number, values: VideoFields) {
  await db.update(videos).set(values).where(eq(videos.id, id))
}

export async function deleteVideo(id: number) {
  await db.delete(videos).where(eq(videos.id, id))
}
