import type { ProjectListItem } from '#shared/types/project'

import { request } from './client'

export const PROJECTS_PATH = '/api/projects'

export const projectsApi = {
  path: PROJECTS_PATH,
  list: () => request<ProjectListItem[]>(PROJECTS_PATH),
}
