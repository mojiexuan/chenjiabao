import { getAdminProjects } from '~~/server/modules/projects/projects.repository'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return getAdminProjects()
})
