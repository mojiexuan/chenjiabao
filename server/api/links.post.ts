import { submitFriendLinkApplication } from '~~/server/modules/links/links.service'

export default defineEventHandler(async (event) => {
  const settings = await getSettings()
  if (!settings.linkApplyEnabled) {
    throw createError({ statusCode: 403, statusMessage: '友链申请已关闭' })
  }

  const body = await validateBody(event, linkApplySchema)

  const ipHash = clientIpHash(event)
  if (!(await checkRateLimit(`link:${ipHash}`, 2, 10 * 60_000))) {
    throw createError({ statusCode: 429, statusMessage: '提交太频繁了，稍后再试' })
  }

  await submitFriendLinkApplication(body)

  const notifyTo = settings.notifyEmail
  if (notifyTo) {
    event.waitUntil(
      sendMail({
        to: notifyTo,
        subject: `新友链申请 · ${body.name}`,
        html: `<p><strong>${escapeHtml(body.name)}</strong> 申请友链</p>
<p>${escapeHtml(body.url)}</p>
<p>${escapeHtml(body.description)}</p>`,
      }),
    )
  }

  return { ok: true, message: '申请已提交，我会尽快看的' }
})
