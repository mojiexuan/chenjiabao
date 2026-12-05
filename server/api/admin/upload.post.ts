/**
 * 文件经服务端转发到 OSS。
 * 相比预签名直传多一跳带宽，但省掉存储桶跨域配置，
 * 而且 AccessKey 完全不出服务端。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)

  if (!ossReady()) {
    throw createError({
      statusCode: 503,
      statusMessage: 'OSS 未配置，请补全 ALIBABA_CLOUD_OSS_* 环境变量',
    })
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

  const { url, key } = await uploadBuffer({
    buffer: file.data,
    filename: file.filename,
    contentType,
  })

  // 尺寸由前端读取后回传，服务端不引入 sharp
  const width = Number(parts?.find((p) => p.name === 'width')?.data?.toString()) || null
  const height = Number(parts?.find((p) => p.name === 'height')?.data?.toString()) || null

  await createMediaRecord({
    url,
    key,
    filename: file.filename.slice(0, 255),
    mimeType: contentType,
    size: file.data.length,
    width,
    height,
  })

  return { ok: true, url, key, width, height }
})
