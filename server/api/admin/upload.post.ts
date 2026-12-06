import { z } from 'zod'

import { storeUploadedMedia } from '~~/server/modules/media/media.service'
import { detectMediaType } from '~~/server/utils/media-type'

const dimensionsSchema = z.object({
  width: z.coerce.number().int().positive().max(20_000).nullable(),
  height: z.coerce.number().int().positive().max(20_000).nullable(),
})

/**
 * 文件经服务端转发到 OSS，AccessKey 不出服务端。
 */
export default defineEventHandler(async (event) => {
  const user = requireAdmin(event)

  if (!ossReady()) {
    throw createError({
      statusCode: 503,
      statusMessage: 'OSS 未配置，请补全 ALIBABA_CLOUD_OSS_* 环境变量',
    })
  }

  const ipHash = clientIpHash(event)
  if (!(await checkRateLimit(`upload:${user.id}:${ipHash}`, 30, 10 * 60_000))) {
    throw createError({ statusCode: 429, statusMessage: '上传太频繁了，稍后再试' })
  }

  const parts = await readMultipartFormData(event)
  const file = parts?.find((p) => p.name === 'file' && p.filename)

  if (!file?.filename || !file.data?.length) {
    throw createError({ statusCode: 400, statusMessage: '没有收到文件' })
  }
  if (file.data.length > MAX_UPLOAD_BYTES) {
    throw createError({
      statusCode: 413,
      statusMessage: `文件超过 ${MAX_UPLOAD_BYTES / 1024 / 1024}MB 上限`,
    })
  }

  const contentType = file.type ?? 'application/octet-stream'
  if (!ALLOWED_TYPES.includes(contentType as (typeof ALLOWED_TYPES)[number])) {
    throw createError({ statusCode: 415, statusMessage: `不支持的文件类型：${contentType}` })
  }

  const detected = detectMediaType(file.data)
  if (detected !== contentType) {
    throw createError({ statusCode: 415, statusMessage: '文件内容与声明的类型不符' })
  }

  const widthRaw = parts?.find((p) => p.name === 'width')?.data?.toString().trim()
  const heightRaw = parts?.find((p) => p.name === 'height')?.data?.toString().trim()
  const dimensions = dimensionsSchema.safeParse({
    width: widthRaw || null,
    height: heightRaw || null,
  })
  if (!dimensions.success) {
    throw createError({ statusCode: 400, statusMessage: '图片尺寸不合法' })
  }

  const { url, key } = await storeUploadedMedia({
    buffer: file.data,
    filename: file.filename,
    contentType,
    width: dimensions.data.width,
    height: dimensions.data.height,
  })

  return { ok: true, url, key, width: dimensions.data.width, height: dimensions.data.height }
})
