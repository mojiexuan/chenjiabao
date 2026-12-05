/**
 * 当前会话。前端 useAuth 靠它拿用户信息，未登录返回 user: null 而不是 401 ——
 * 页头、评论框这些地方需要区分「匿名」和「出错」。
 */
export default defineEventHandler((event) => {
  return { user: getOptionalUser(event) }
})
