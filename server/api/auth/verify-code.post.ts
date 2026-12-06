const MESSAGES = {
  not_found: '请先获取验证码',
  expired: '验证码已过期，请重新获取',
  too_many: '错误次数过多，请重新获取验证码',
  mismatch: '验证码不对',
} as const

export default defineEventHandler(async (event) => {
  const { email, code } = await validateBody(event, verifyCodeSchema)

  const ipHash = clientIpHash(event)
  if (!(await checkRateLimit(`verify:${ipHash}`, 10, 10 * 60_000))) {
    throw createError({ statusCode: 429, statusMessage: '尝试次数过多，请稍后再试' })
  }

  const result = await verifyCode(email, code)
  if (!result.ok) {
    throw createError({ statusCode: 401, statusMessage: MESSAGES[result.reason] })
  }

  // 验证通过：没注册过就自动建号，第一个用户是超管
  const { user, created } = await findOrCreateUser(email)

  const { token, expiresAt } = await issueSession(event, user.id)
  // 清理过期会话失败不影响登录
  await pruneSessions().catch(() => {})

  return {
    ok: true,
    created,
    token,
    expiresAt: expiresAt.toISOString(),
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatar: user.avatar,
      role: user.role,
    },
    message: created
      ? user.role === 'super_admin'
        ? '欢迎，你已获得超级管理员权限'
        : '注册成功，欢迎'
      : '登录成功',
  }
})
