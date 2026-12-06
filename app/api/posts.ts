import type { Paginated } from '#shared/types/api'
import type {
  AdminPostDetail,
  AdminPostRow,
  PostDetail,
  PostListItem,
} from '#shared/types/post'

import { http, request } from './client'

export const POSTS_PATH = '/api/posts'
export const ADMIN_POSTS_PATH = '/api/admin/posts'
export const BULK_POSTS_PATH = '/api/admin/bulk/posts'

export type PostListQuery = {
  page?: number
  perPage?: number
  q?: string
  category?: string
  tag?: string
  featured?: boolean
}

export type AdminPostListQuery = {
  status?: 'draft' | 'published'
  search?: string
  page?: number
  limit?: number
}

/** 详情接口的完整响应。评论结构在评论域稳定后再收口到 shared/types/comment。 */
export type PostDetailResponse = {
  post: PostDetail
  html: string
  toc: { id: string; text: string; level: number }[]
  comments: {
    items: {
      id: number
      parentId: number | null
      authorName: string
      authorWebsite: string | null
      content: string
      isAuthor: boolean
      createdAt: string
      emailHash: string
    }[]
    totalRoots: number
    total: number
    page: number
    perPage: number
  }
  related: PostListItem[]
  adjacent: { prev: { slug: string; title: string } | null; next: { slug: string; title: string } | null }
}

export const postsApi = {
  path: POSTS_PATH,
  list: (query: PostListQuery = {}) => request<Paginated<PostListItem>>(POSTS_PATH, { query }),
  detailPath: (slug: string) => `${POSTS_PATH}/${encodeURIComponent(slug)}`,
  detail: (slug: string) => request<PostDetailResponse>(postsApi.detailPath(slug)),
  exportPath: (slug: string) => `${postsApi.detailPath(slug)}/export`,
  exportText: (slug: string) =>
    request<{ markdown: string; llm: string }>(postsApi.exportPath(slug)),
  commentsPath: (slug: string) => `${postsApi.detailPath(slug)}/comments`,

  admin: {
    path: ADMIN_POSTS_PATH,
    list: (query: AdminPostListQuery = {}) =>
      request<{ items: AdminPostRow[]; total: number }>(ADMIN_POSTS_PATH, { query }),
    detailPath: (id: number) => `${ADMIN_POSTS_PATH}/${id}`,
    detail: (id: number) => request<AdminPostDetail>(postsApi.admin.detailPath(id)),
    create: (body: unknown) => http.post<{ ok: true; id: number; slug: string }>(ADMIN_POSTS_PATH, body),
    update: (id: number, body: unknown) =>
      http.put<{ ok: true; slug: string; previousSlug: string }>(postsApi.admin.detailPath(id), body),
    remove: (id: number) =>
      http.del<{ ok: true; slug: string }>(postsApi.admin.detailPath(id)),
    toggle: (id: number, field: 'status' | 'featured') =>
      http.post<{ ok: true }>(`${postsApi.admin.detailPath(id)}/toggle`, { field }),
    bulk: (ids: number[], action: 'delete' | 'publish' | 'draft' | 'feature' | 'unfeature') =>
      http.post<{ ok: true; affected: number }>(BULK_POSTS_PATH, { ids, action }),
  },
}
