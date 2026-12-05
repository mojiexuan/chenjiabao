/** 关于页工具箱里的一个工具。 */
export type ToolboxTool = {
  id: number
  name: string
}

/** 关于页工具箱分类：工具按分类分组展示。 */
export type ToolboxCategory = {
  id: number
  name: string
  tools: ToolboxTool[]
}

/** 后台分类行。 */
export type AdminToolCategory = {
  id: number
  name: string
  order: number
}

/** 后台工具行。 */
export type AdminTool = {
  id: number
  categoryId: number
  name: string
  order: number
}

export type AdminToolboxData = {
  categories: AdminToolCategory[]
  tools: AdminTool[]
}
