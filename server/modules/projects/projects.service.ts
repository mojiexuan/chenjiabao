import type { ProjectInput } from '#shared/schemas/content'

import {
  deleteProject as deleteProjectInDb,
  insertProject,
  updateProject as updateProjectInDb,
} from './projects.repository'
import type { ProjectWriteValues } from './projects.types'

/**
 * 写入时把空串收成 null：表单里「没填」是空串，库里「没有」是 null，
 * 前台判断 v-if 只认一种就够了。
 */
function projectValues(input: ProjectInput): ProjectWriteValues {
  return {
    ...input,
    description: input.description || null,
    repoUrl: input.repoUrl || null,
    coverImage: input.coverImage || null,
    techStack: input.techStack || null,
    year: input.year ?? null,
  }
}

export async function createProject(input: ProjectInput) {
  return insertProject(projectValues(input))
}

export async function updateProject(id: number, input: ProjectInput) {
  return updateProjectInDb(id, projectValues(input))
}

export async function deleteProject(id: number) {
  return deleteProjectInDb(id)
}
