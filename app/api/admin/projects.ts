import type { ProjectInput } from '#shared/schemas/content'
import type { AdminProjectRow } from '#shared/types/project'

import { http, request } from '../client'

export const ADMIN_PROJECTS_PATH = '/api/admin/projects'

export const adminProjectsApi = {
  path: ADMIN_PROJECTS_PATH,
  list: () => request<AdminProjectRow[]>(ADMIN_PROJECTS_PATH),
  create: (body: ProjectInput) =>
    http.post<{ ok: true; id: number }>(ADMIN_PROJECTS_PATH, body),
  update: (id: number, body: ProjectInput) =>
    http.put<{ ok: true }>(`${ADMIN_PROJECTS_PATH}/${id}`, body),
  remove: (id: number) => http.del<{ ok: true }>(`${ADMIN_PROJECTS_PATH}/${id}`),
}
