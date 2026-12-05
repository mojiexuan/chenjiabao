import { getAccountProfile } from '~~/server/modules/account/account.repository'

/** 会话里只存了精简字段，bio 和注册时间要回库取 */
export default defineEventHandler(async (event) => {
  const sessionUser = requireUser(event)

  const row = await getAccountProfile(sessionUser.id)

  // 会话还在但用户被删了
  if (!row) throw createError({ statusCode: 404, statusMessage: '账号不存在' })

  return row
})
