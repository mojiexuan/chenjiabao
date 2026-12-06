import { randomBytes } from 'node:crypto'
import path from 'node:path'

import OSS from 'ali-oss'

import { logError, logWarn } from './logger'

// @types/ali-oss 还没补上 authorizationV4，运行时（6.22+）是支持的
type OssOptions = OSS.Options & { authorizationV4?: boolean }

/** 所有上传都落在这个前缀下，方便 RAM 授权按前缀收口 */
export const OSS_KEY_PREFIX = 'chenjiabao/blog'

export const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'video/mp4',
  'video/webm',
] as const

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

let client: OSS | null = null

export function ossReady(): boolean {
  return ossConfig() !== null
}

function getClient(): OSS {
  const c = ossConfig()
  if (!c) {
    throw createError({
      statusCode: 503,
      statusMessage: 'OSS 未配置，请补全 ALIBABA_CLOUD_OSS_* 环境变量',
    })
  }
  const options: OssOptions = {
    region: c.region,
    accessKeyId: c.accessKeyId,
    accessKeySecret: c.accessKeySecret,
    bucket: c.bucket,
    endpoint: c.endpoint,
    // endpoint 是 CNAME 到 OSS 的自定义域名
    cname: true,
    authorizationV4: true,
  }
  client ??= new OSS(options)
  return client
}

/** 相对路径补成完整 URL；已经是完整 URL 的原样返回 */
export function getFullUrl(filePath: string | null): string | null {
  if (!filePath || filePath.startsWith('http')) return filePath
  const c = ossConfig()
  if (!c) return filePath
  const endpoint = c.endpoint.replace(/\/+$/, '')
  return `${endpoint}/${filePath.replace(/^\/+/, '')}`
}

/** 只使用服务端认可的扩展名，不把用户文件名的后缀直接拼进 key */
const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
}

/** chenjiabao/blog/20260808/20260808143022_A3F9K1.jpg */
export function buildObjectName(filename: string, contentType: string): string {
  const now = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const datePath = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`
  const compact = `${datePath}${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  const rand = randomBytes(4).toString('hex').toUpperCase().slice(0, 6)
  const ext = EXTENSION_BY_TYPE[contentType] ?? (path.extname(filename).toLowerCase() || '.bin')
  return `${OSS_KEY_PREFIX}/${datePath}/${compact}_${rand}${ext}`
}

export async function uploadBuffer(params: {
  buffer: Buffer
  filename: string
  contentType: string
}): Promise<{ url: string; key: string }> {
  const objectName = buildObjectName(params.filename, params.contentType)

  try {
    const res = await getClient().put(objectName, params.buffer, {
      headers: {
        'x-oss-storage-class': 'Standard',
        // 浏览器里直接预览而不是弹下载
        'Content-Disposition': 'inline',
        'Content-Type': params.contentType,
        'x-oss-forbid-overwrite': 'true',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
    return { url: getFullUrl(res.name) ?? res.url, key: res.name }
  } catch (err) {
    logError('oss', '上传失败', err)
    throw createError({ statusCode: 502, statusMessage: '上传到 OSS 失败' })
  }
}

/** 传完整 URL 或对象名都行，内部统一剥成对象名 */
export async function deleteObject(urlOrKey: string | null): Promise<void> {
  if (!urlOrKey) return

  const c = ossConfig()
  if (!c) return
  const prefix = `${c.endpoint.replace(/\/+$/, '')}/`
  const objectName = urlOrKey.startsWith(prefix)
    ? urlOrKey.slice(prefix.length)
    : urlOrKey.replace(/^\/+/, '')

  // 只允许删自己前缀下的对象，避免传入任意 key 误删桶内其他文件
  if (!objectName.startsWith(`${OSS_KEY_PREFIX}/`)) {
    logWarn('oss', '跳过前缀外的删除请求')
    return
  }

  try {
    await getClient().delete(objectName)
  } catch (err) {
    logError('oss', '删除失败', err)
    throw createError({ statusCode: 502, statusMessage: '从 OSS 删除失败' })
  }
}
