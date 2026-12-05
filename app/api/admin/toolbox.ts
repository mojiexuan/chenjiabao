import type { ToolCategoryInput, ToolInput } from '#shared/schemas/content'
import type { AdminToolboxData } from '#shared/types/toolbox'

import { http, request } from '../client'

export const ADMIN_TOOLBOX_PATH = '/api/admin/toolbox'
export const ADMIN_TOOL_CATEGORIES_PATH = '/api/admin/tool-categories'
export const ADMIN_TOOLS_PATH = '/api/admin/tools'

export const adminToolboxApi = {
  path: ADMIN_TOOLBOX_PATH,
  list: () => request<AdminToolboxData>(ADMIN_TOOLBOX_PATH),

  createCategory: (body: ToolCategoryInput) =>
    http.post<{ ok: true; id: number }>(ADMIN_TOOL_CATEGORIES_PATH, body),
  updateCategory: (id: number, body: ToolCategoryInput) =>
    http.put<{ ok: true }>(`${ADMIN_TOOL_CATEGORIES_PATH}/${id}`, body),
  removeCategory: (id: number) =>
    http.del<{ ok: true }>(`${ADMIN_TOOL_CATEGORIES_PATH}/${id}`),

  createTool: (body: ToolInput) =>
    http.post<{ ok: true; id: number }>(ADMIN_TOOLS_PATH, body),
  updateTool: (id: number, body: ToolInput) =>
    http.put<{ ok: true }>(`${ADMIN_TOOLS_PATH}/${id}`, body),
  removeTool: (id: number) => http.del<{ ok: true }>(`${ADMIN_TOOLS_PATH}/${id}`),
}
