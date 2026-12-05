import { uploadAccountAvatar } from '~~/server/modules/account/account.service'

const AVATAR_MAX_BYTES = 2 * 1024 * 1024
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] as const

/**
 * 头像上传。不复用 /api/admin/upload —— 那个要超管权限，
 * 而且限额 50MB、允许视频，给普通用户开太宽。
 *
 * 也不写 media 表：媒体库是站长的素材管理，不该被用户头像灌进去。
 */
export default defineEventHandler(async (event) => {
  const user = requireUser(event)

  if (!ossReady()) {
    throw createError({ statusCode: 503, statusMessage: 'OSS 未配置，暂时不能上传头像' })
  }

  const ipHash = clientIpHash(event)
  if (!(await checkRateLimit(`avatar:${user.id}:${ipHash}`, 5, 10 * 60_000))) {
    throw createError({ statusCode: 429, statusMessage: '上传太频繁了，稍后再试' })
  }

  const parts = await readMultipartFormData(event)
  const file = parts?.find((p) => p.name === 'file' && p.filename)

  if (!file?.filename || !file.data?.length) {
    throw createError({ statusCode: 400, statusMessage: '没有收到文件' })
  }
  if (file.data.length > AVATAR_MAX_BYTES) {
    throw createError({ statusCode: 413, statusMessage: '头像不能超过 2MB' })
  }

  const contentType = file.type ?? ''
  if (!AVATAR_TYPES.includes(contentType as (typeof AVATAR_TYPES)[number])) {
    throw createError({ statusCode: 415, statusMessage: '只支持 JPG / PNG / WebP / AVIF' })
  }

  const url = await uploadAccountAvatar({
    buffer: file.data,
    filename: file.filename,
    contentType,
  })

  return { ok: true, url }
})
