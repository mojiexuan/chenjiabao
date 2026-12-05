/** 分类 + 公开文章数。 */
export type CategoryWithCount = {
  id: number
  slug: string
  name: string
  description: string | null
  color: string
  postCount: number
}

/** 标签 + 公开文章数。 */
export type TagWithCount = {
  slug: string
  name: string
  postCount: number
}

/** 后台分类行：带 order/createdAt，编辑表单要回填。 */
export type AdminCategoryRow = CategoryWithCount & {
  order: number
  createdAt: string | Date
}

/** 后台标签行：带 id，删除/改名要用。 */
export type AdminTagRow = TagWithCount & {
  id: number
}
