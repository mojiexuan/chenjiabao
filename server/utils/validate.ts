import type { H3Event } from 'h3'
import { z, type ZodTypeAny } from 'zod'

import { idSchema } from '#shared/schemas/common'

/**
 * 统一的入参校验。
 *
 * 直接把 `schema.parse` 交给 readValidatedBody 的话，ZodError 会被原样抛成 400，
 * 前端拿到的是一坨 issues JSON。这里统一转成第一条中文提示，
 * 同时把完整 issues 放进 data.issues 供表单逐字段标红。
 */

function toError(err: unknown): never {
  if (err instanceof z.ZodError) {
    const first = err.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: first?.message ?? '参数不合法',
      data: {
        message: first?.message ?? '参数不合法',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    })
  }
  throw err
}

/** 校验请求体 */
export async function validateBody<T extends ZodTypeAny>(
  event: H3Event,
  schema: T,
): Promise<z.output<T>> {
  const raw = await readBody(event).catch(() => undefined)
  const result = schema.safeParse(raw)
  if (!result.success) toError(result.error)
  return result.data
}

/** 校验查询参数 */
export function validateQuery<T extends ZodTypeAny>(event: H3Event, schema: T): z.output<T> {
  const result = schema.safeParse(getQuery(event))
  if (!result.success) toError(result.error)
  return result.data
}

/**
 * 取路由参数里的数字 ID。
 * 非法 ID 直接 400 —— 之前各处手写 `Number(getRouterParam(...))` 拿到 NaN
 * 会带进 SQL 变成一次无意义查询，然后报 404，语义不对。
 */
export function requireIdParam(event: H3Event, name = 'id'): number {
  const result = idSchema.safeParse(getRouterParam(event, name))
  if (!result.success) {
    throw createError({ statusCode: 400, statusMessage: 'ID 不合法' })
  }
  return result.data
}

/** 取路由参数里的字符串（slug 一类），做长度与字符兜底 */
export function requireStringParam(event: H3Event, name: string, max = 191): string {
  const raw = getRouterParam(event, name)
  const value = typeof raw === 'string' ? decodeURIComponent(raw).trim() : ''
  if (!value || value.length > max) {
    throw createError({ statusCode: 400, statusMessage: `参数 ${name} 不合法` })
  }
  return value
}
