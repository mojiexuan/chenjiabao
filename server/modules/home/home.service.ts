import { getSiteStats } from '../dashboard/dashboard.service'
import { getPosts } from '../posts/posts.repository'
import { getProjects } from '../projects/projects.repository'
import { getCategoriesWithCount } from '../taxonomy/taxonomy.repository'

/**
 * 首页一次性取齐所有区块数据，避免前端发五个请求。
 *
 * 跨域组合优先走 service；目前 posts / taxonomy / projects 的读查询
 * 仍由各自 repository 暴露（那三个域不在本次重构范围内），所以这里按
 * 现有出口调用，不重复写 SQL。
 */
export async function getHomeData() {
  const [featured, latest, stats, categories, projects] = await Promise.all([
    getPosts({ featuredOnly: true, perPage: 2, withTotal: false }),
    getPosts({ perPage: 6, withTotal: false }),
    getSiteStats(),
    getCategoriesWithCount(),
    getProjects({ featuredOnly: true, limit: 3 }),
  ])

  const showcase = featured.items.length > 0 ? featured.items : latest.items.slice(0, 2)
  const recent = latest.items.filter((p) => !showcase.some((s) => s.id === p.id)).slice(0, 3)

  return { showcase, recent, stats, categories, projects }
}
