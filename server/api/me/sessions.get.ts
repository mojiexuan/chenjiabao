import { listAccountSessions } from '~~/server/modules/account/account.service'

/**
 * 当前账号的登录设备列表。
 *
 * 不返回 token 哈希 —— listAccountSessions 内部比对完就把它剥掉了，
 * 只留一个 `current` 布尔值标出「就是你现在用的这个」。
 */
export default defineEventHandler(async (event) => {
  const user = requireUser(event)
  const sessions = await listAccountSessions(user.id, readToken(event))
  return { sessions }
})
