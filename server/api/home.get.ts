/** 首页一次性取齐所有区块数据，避免前端发五个请求 */
export default defineEventHandler(async () => {
  const [featured, latest, stats, categories, projects] = await Promise.all([
    getPosts({ featuredOnly: true, perPage: 2 }),
    getPosts({ perPage: 6 }),
    getSiteStats(),
    getCategoriesWithCount(),
    getProjects({ featuredOnly: true, limit: 3 }),
  ])

  const showcase = featured.items.length > 0 ? featured.items : latest.items.slice(0, 2)
  const recent = latest.items.filter((p) => !showcase.some((s) => s.id === p.id)).slice(0, 3)

  return { showcase, recent, stats, categories, projects }
})
