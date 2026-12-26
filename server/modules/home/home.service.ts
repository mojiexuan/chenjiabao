import { getSiteStats } from '../dashboard/dashboard.service'
import { listLatestPosts } from '../posts/posts.service'
import { listFeaturedProjects } from '../projects/projects.service'
import { listCategories } from '../taxonomy/taxonomy.service'

/** 首页一次性取齐所有区块数据，避免前端发五个请求。 */
export async function getHomeData() {
  const [featured, latest, stats, categories, projects] = await Promise.all([
    listLatestPosts(2, true),
    listLatestPosts(6),
    getSiteStats(),
    listCategories(),
    listFeaturedProjects(3),
  ])

  const showcase = featured.length > 0 ? featured : latest.slice(0, 2)
  const recent = latest.filter((p) => !showcase.some((s) => s.id === p.id)).slice(0, 3)

  return { showcase, recent, stats, categories, projects }
}
