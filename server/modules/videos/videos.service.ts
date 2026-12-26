import type { z } from 'zod'

import type { videoInputSchema } from '#shared/schemas/content'

import {
  deleteVideo as deleteVideoInDb,
  getAdminVideos,
  getVideos,
  insertVideo,
  updateVideo as updateVideoInDb,
} from './videos.repository'
import type { VideoFields } from './videos.types'
import type { AdminVideoRow, VideoItem } from './videos.vo'

export function listVideos(): Promise<VideoItem[]> {
  return getVideos()
}

export function listAdminVideos(): Promise<AdminVideoRow[]> {
  return getAdminVideos()
}

type VideoInput = z.infer<typeof videoInputSchema>

function videoValues(input: VideoInput, slug: string): VideoFields {
  return {
    title: input.title,
    slug,
    description: input.description || null,
    provider: input.provider,
    videoUrl: input.videoUrl,
    thumbnail: input.thumbnail || null,
    duration: input.duration ?? null,
    visible: input.visible,
    order: input.order,
  }
}

export async function createVideo(input: VideoInput, slug: string) {
  return insertVideo({ ...videoValues(input, slug), publishedAt: new Date() })
}

export async function updateVideo(id: number, input: VideoInput, slug: string) {
  await updateVideoInDb(id, videoValues(input, slug))
}

export async function deleteVideo(id: number) {
  await deleteVideoInDb(id)
}
