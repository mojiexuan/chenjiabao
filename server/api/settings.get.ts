/** 公开设置。notifyEmail / analyticsScript 不下发。 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=60, s-maxage=60')
  return pickPublicSettings(await getSettings())
})
