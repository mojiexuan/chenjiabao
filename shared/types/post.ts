export type PostCategoryRef = {
  slug: string
  name: string
  color: string
}

/** 文章列表项。首页、列表、分类、标签、相关阅读共用。 */
export type PostListItem = {
  id: number
  slug: string
  title: string
  excerpt: string | null
  coverImage: string | null
  publishedAt: string | null
  views: number
  readingTime: number
  featured: boolean
  category: PostCategoryRef | null
}

export type PostCover = {
  url: string
  width: number | null
  height: number | null
}

export type PostTag = {
  slug: string
  name: string
}

/** 文章详情。content/categoryId 只在服务端使用，不下发。 */
export type PostDetail = {
  id: number
  slug: string
  title: string
  excerpt: string | null
  coverImage: string | null
  publishedAt: string | null
  updatedAt: string
  views: number
  readingTime: number
  seoTitle: string | null
  seoDescription: string | null
  ogImage: string | null
  category: PostCategoryRef | null
  tags: PostTag[]
  covers: PostCover[]
}

export type AdjacentPost = {
  slug: string
  title: string
}

export type AdjacentPosts = {
  prev: AdjacentPost | null
  next: AdjacentPost | null
}

/** 后台文章列表行。 */
export type AdminPostRow = {
  id: number
  title: string
  slug: string
  status: 'draft' | 'published'
  featured: boolean
  views: number
  publishedAt: string | null
  updatedAt: string
  categoryName: string | null
  categoryColor: string | null
}

/** 后台编辑页要的完整字段（含标签 id 和附加封面）。 */
export type AdminPostDetail = {
  id: number
  slug: string
  title: string
  excerpt: string | null
  content: string
  coverImage: string | null
  status: 'draft' | 'published'
  featured: boolean
  publishedAt: string | null
  categoryId: number | null
  views: number
  readingTime: number
  seoTitle: string | null
  seoDescription: string | null
  ogImage: string | null
  createdAt: string
  updatedAt: string
  tags: { id: number; name: string }[]
  extraCovers: PostCover[]
}

export type PostOgMeta = {
  title: string
  publishedAt: string | null
  readingTime: number
  categoryName: string | null
}
