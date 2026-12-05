import type { CategoryWithCount, TagWithCount } from '#shared/types/taxonomy'

import { http, request } from './client'

export const TAXONOMY_PATH = '/api/taxonomy'
export const ADMIN_CATEGORIES_PATH = '/api/admin/categories'
export const ADMIN_TAGS_PATH = '/api/admin/tags'

export type TaxonomyPayload = {
  categories: CategoryWithCount[]
  tags: TagWithCount[]
}

export const taxonomyApi = {
  path: TAXONOMY_PATH,
  get: () => request<TaxonomyPayload>(TAXONOMY_PATH),

  categories: {
    path: ADMIN_CATEGORIES_PATH,
    list: () => request<unknown[]>(ADMIN_CATEGORIES_PATH),
    create: (body: unknown) => http.post<{ ok: true; id: number }>(ADMIN_CATEGORIES_PATH, body),
    update: (id: number, body: unknown) =>
      http.put<{ ok: true }>(`${ADMIN_CATEGORIES_PATH}/${id}`, body),
    remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_CATEGORIES_PATH}/${id}`),
  },

  tags: {
    path: ADMIN_TAGS_PATH,
    list: () => request<unknown[]>(ADMIN_TAGS_PATH),
    create: (body: unknown) => http.post<{ ok: true; id: number }>(ADMIN_TAGS_PATH, body),
    update: (id: number, body: unknown) =>
      http.put<{ ok: true }>(`${ADMIN_TAGS_PATH}/${id}`, body),
    remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_TAGS_PATH}/${id}`),
  },
}
