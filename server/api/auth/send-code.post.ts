import { isUniqueViolation } from '~~/server/utils/db-errors'

export default defineEventHandler(async (event) => {
  const { email } = await validateBody(event, sendCodeSchema)

  const ipHash = clientIpHash(event)
  // 同 IP 十分钟最多 8 次，防止拿别人邮箱刷邮件
  if (!(await checkRateLimit(`code:ip:${ipHash}`, 8, 10 * 60_000))) {
    throw createError({ statusCode: 429, statusMessage: '请求太频繁了，稍后再试' })
  }

  // 同邮箱 60 秒内不重发。用库里的记录判断而不是内存计数器 ——
  // 记录只在发信成功后才写入，所以发信失败不会误锁用户。
  if (await hasRecentCode(email)) {
    throw createError({ statusCode: 429, statusMessage: '验证码已发送，请 60 秒后再试' })
  }

  const { siteName } = await getSettings()

  // 发信成功才落库，失败就当这次请求没发生过，用户可以立刻重试
  try {
    await issueCode(email, ipHash, async (code) => {
      // 开发环境且没配 SMTP：打到控制台就算送达，本地不装邮件服务也能登录。
      // 生产环境不走这条 —— 没配 SMTP 就该明确报错，而不是静默地让人登不进来。
      if (import.meta.dev && !mailReady()) {
        logInfo('auth', `${email} 的登录验证码：${code}`)
        return
      }

      await sendMailStrict({
        to: email,
        subject: `${code} 是你的登录验证码 · ${siteName}`,
        html: codeTemplate({ code, siteName, minutes: CODE_TTL_MINUTES }),
      })
      if (import.meta.dev) logInfo('auth', `${email} 的验证码：${code}`)
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw createError({ statusCode: 429, statusMessage: '验证码已发送，请稍后再试' })
    }
    throw error
  }

  event.waitUntil(pruneExpiredCodes().catch(() => {}))

  return { ok: true, message: '验证码已发送，10 分钟内有效', expiresInMinutes: CODE_TTL_MINUTES }
})
