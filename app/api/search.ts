import { request } from './client'

export const SEARCH_PATH = '/api/search'

/*
 * 临时类型：shared/types 里还没有搜索域类型。
 * 待搜索契约收口到 shared/types/search.ts 后替换，命令面板不用动。
 */
export type SearchResult = {
  posts: { slug: string; title: string; excerpt: string | null }[]
  videos: { slug: string; title: string }[]
  albums: { slug: string; title: string }[]
}

export const searchApi = {
  path: SEARCH_PATH,
  search: (q: string) => request<SearchResult>(SEARCH_PATH, { query: { q } }),
}
