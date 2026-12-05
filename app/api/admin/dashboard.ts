import type { DashboardData } from '#shared/types/dashboard'

import { request } from '../client'

export const ADMIN_DASHBOARD_PATH = '/api/admin/dashboard'

export type { DashboardData }

export const adminDashboardApi = {
  path: ADMIN_DASHBOARD_PATH,
  get: () => request<DashboardData>(ADMIN_DASHBOARD_PATH),
}
