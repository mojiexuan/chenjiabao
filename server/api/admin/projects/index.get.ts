import { listAdminProjects } from '~~/server/modules/projects/projects.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminProjects()
})
