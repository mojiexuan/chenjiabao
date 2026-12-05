import { getAdminCategories } from '~~/server/modules/taxonomy/taxonomy.repository'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return getAdminCategories()
})
