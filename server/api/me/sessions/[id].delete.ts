/** 下线某个设备。越权防护见 revokeOwnSession：不属于自己的会话一律当不存在 */
export default defineEventHandler(async (event) => {
  const user = requireUser(event)
  const id = requireIdParam(event, 'id')

  if (!(await revokeOwnSession(user.id, id))) {
    throw createError({ statusCode: 404, statusMessage: '该登录记录不存在或已失效' })
  }

  return { ok: true }
})
