import { getHomeData } from '~~/server/modules/home/home.service'

/** 首页一次性取齐所有区块数据，避免前端发五个请求 */
export default defineEventHandler(async () => {
  return getHomeData()
})
