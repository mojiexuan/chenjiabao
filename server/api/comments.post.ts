import { submitComment } from '~~/server/modules/comments/comments.service'

export default defineEventHandler(async (event) => {
  const settings = await getSettings()
  if (!settings.commentsEnabled) {
    throw createError({ statusCode: 403, statusMessage: '评论功能已关闭' })
  }

  const body = await validateBody(event, commentInputSchema)
  const sessionUser = getOptionalUser(event)

  // 登录用户的昵称邮箱一律取会话里的，忽略前端传值 —— 否则能顶着别人的名字发言
  const authorName = (sessionUser?.name ?? body.authorName ?? '').slice(0, 60)
  const authorEmail = sessionUser?.email ?? body.authorEmail
  if (!authorName || !authorEmail) {
    throw createError({ statusCode: 400, statusMessage: '请填写昵称和邮箱，或先登录' })
  }

  const ipHash = clientIpHash(event)
  if (!(await checkRateLimit(`comment:${ipHash}`, 3, 60_000))) {
    throw createError({ statusCode: 429, statusMessage: '评论太频繁了，等一分钟再试' })
  }

  // 超管自己的评论直接过审并标记为作者
  const isAdmin = sessionUser?.role === 'super_admin'

  const result = await submitComment({
    postId: body.postId,
    parentId: body.parentId ?? null,
    userId: sessionUser?.id ?? null,
    authorName,
    authorEmail,
    authorWebsite: body.authorWebsite || null,
    content: body.content,
    isAdmin,
    // 关掉审核后普通评论直接显示
    requireApproval: settings.commentsRequireApproval,
    ipHash,
    userAgent: getHeader(event, 'user-agent')?.slice(0, 300) ?? null,
  })

  if (!result.ok) {
    if (result.reason === 'post-unavailable') {
      throw createError({ statusCode: 404, statusMessage: '文章不存在' })
    }
    throw createError({ statusCode: 400, statusMessage: '回复的评论不存在' })
  }

  const { post, autoApprove } = result

  const notifyTo = settings.notifyEmail
  if (notifyTo && !isAdmin) {
    const base = await resolveSiteUrl()
    event.waitUntil(
      sendMail({
        to: notifyTo,
        subject: autoApprove ? `新评论 · ${post.title}` : `新评论待审核 · ${post.title}`,
        html: commentNotifyTemplate({
          postTitle: post.title,
          postUrl: `${base}/posts/${post.slug}`,
          authorName,
          content: body.content,
        }),
      }),
    )
  }

  return {
    ok: true,
    message: autoApprove ? '评论已发布' : '评论已提交，审核通过后就会显示',
  }
})
