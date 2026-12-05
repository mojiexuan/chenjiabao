import type { ToolboxCategory } from '#shared/types/toolbox'

import { request } from './client'

export const TOOLBOX_PATH = '/api/toolbox'

export const toolboxApi = {
  path: TOOLBOX_PATH,
  list: () => request<ToolboxCategory[]>(TOOLBOX_PATH),
}
