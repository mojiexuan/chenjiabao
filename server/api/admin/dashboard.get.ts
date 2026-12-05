import { getDashboardData } from '~~/server/modules/dashboard/dashboard.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return getDashboardData()
})
