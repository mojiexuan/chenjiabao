/** 前台项目项。首页只取精选，项目页取全部可见项目。 */
export type ProjectListItem = {
  id: number
  name: string
  description: string | null
  url: string
  repoUrl: string | null
  coverImage: string | null
  techStack: string | null
  year: number | null
  featured: boolean
}

/** 后台项目行：带 visible/order，编辑表单要回填。 */
export type AdminProjectRow = ProjectListItem & {
  visible: boolean
  order: number
}
