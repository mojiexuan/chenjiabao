import type { SiteStats } from './dashboard'
import type { PostListItem } from './post'
import type { ProjectListItem } from './project'
import type { CategoryWithCount } from './taxonomy'

/** 首页一次性取齐的区块数据，避免前端发五个请求。 */
export type HomeData = {
  showcase: PostListItem[]
  recent: PostListItem[]
  stats: SiteStats
  categories: CategoryWithCount[]
  projects: ProjectListItem[]
}
