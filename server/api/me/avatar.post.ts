import { uploadAccountAvatar } from '~~/server/modules/account/account.service'
import { deleteObject } from '~~/server/utils/oss'
import { logError } from '~~/server/utils/logger'
import { detectMediaType } from '~~/server/utils/media-type'

const AVATAR_MAX_BYTES = 2 * 1024 * 1024
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] as const

/** 头像上传：独立限额，普通用户可用 */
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

  if (detectMediaType(file.data) !== contentType) {
    throw createError({ statusCode: 415, statusMessage: '文件内容与声明的类型不符' })
  }

  const oldAvatar = user.avatar
  const url = await uploadAccountAvatar({
    buffer: file.data,
    filename: file.filename,
    contentType,
  })

  if (oldAvatar && oldAvatar !== url) {
    await deleteObject(oldAvatar).catch((error) => logError('avatar', '删除旧头像失败', error))
  }

  return { ok: true, url }
})
