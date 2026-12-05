export type SearchPost = {
  slug: string
  title: string
  excerpt: string | null
}

export type SearchVideo = {
  slug: string
  title: string
}

export type SearchAlbum = {
  slug: string
  title: string
}

/** 命令面板的跨类型搜索结果，每类最多 perType 条。 */
export type SearchResults = {
  posts: SearchPost[]
  videos: SearchVideo[]
  albums: SearchAlbum[]
}
