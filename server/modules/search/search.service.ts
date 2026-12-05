import type { SearchResults } from '#shared/types/search'

import { searchAlbums, searchPosts, searchVideos } from './search.repository'

/** 命令面板用的跨类型搜索，每类最多 perType 条，只查已发布 / 可见的内容 */
export async function searchContent(q: string, perType = 5): Promise<SearchResults> {
  const [posts, videos, albums] = await Promise.all([
    searchPosts(q, perType),
    searchVideos(q, perType),
    searchAlbums(q, perType),
  ])
  return { posts, videos, albums }
}
