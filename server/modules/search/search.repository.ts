import { and, desc, eq, ilike, or } from 'drizzle-orm'

import type { SearchAlbum, SearchPost, SearchVideo } from '#shared/types/search'

import { db } from '../../db'
import { albums, posts, videos } from '../../db/schema'
import { livePostFilter } from '../posts/posts.repository'

/** 命令面板搜索：只查已发布 / 可见的内容，每类由 service 限定条数。 */
export async function searchPosts(q: string, limit: number): Promise<SearchPost[]> {
  const kw = `%${q}%`
  return db
    .select({ slug: posts.slug, title: posts.title, excerpt: posts.excerpt })
    .from(posts)
    .where(and(livePostFilter(), or(ilike(posts.title, kw), ilike(posts.excerpt, kw))!))
    .orderBy(desc(posts.publishedAt))
    .limit(limit)
}

export async function searchVideos(q: string, limit: number): Promise<SearchVideo[]> {
  return db
    .select({ slug: videos.slug, title: videos.title })
    .from(videos)
    .where(and(eq(videos.visible, true), ilike(videos.title, `%${q}%`)))
    .orderBy(desc(videos.publishedAt))
    .limit(limit)
}

export async function searchAlbums(q: string, limit: number): Promise<SearchAlbum[]> {
  return db
    .select({ slug: albums.slug, title: albums.title })
    .from(albums)
    .where(and(eq(albums.visible, true), ilike(albums.title, `%${q}%`)))
    .limit(limit)
}
