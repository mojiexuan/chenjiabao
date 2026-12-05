import { updateAccountProfile } from '~~/server/modules/account/account.service'

export default defineEventHandler(async (event) => {
  const sessionUser = requireUser(event)
  const input = await validateBody(event, profileInputSchema)

  const ipHash = clientIpHash(event)
  // 头像换来换去会往 OSS 堆垃圾文件，限一下
  if (!(await checkRateLimit(`profile:${sessionUser.id}:${ipHash}`, 10, 10 * 60_000))) {
    throw createError({ statusCode: 429, statusMessage: '改得太频繁了，稍后再试' })
  }

  const updated = await updateAccountProfile(sessionUser.id, input)

  if (!updated) throw createError({ statusCode: 404, statusMessage: '账号不存在' })

  // 会话不缓存昵称头像（每次请求从 users 表读），这里无需再同步会话。
  // 前端拿返回值更新本地状态即可。
  return { ok: true, user: updated }
})
