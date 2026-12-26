import { listAdminCategories } from '~~/server/modules/taxonomy/taxonomy.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminCategories()
})
