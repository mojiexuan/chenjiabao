/**
 * 前端唯一的请求入口。
 *
 * 页面不直接调 $fetch：错误结构、状态码、提示文案都在这里归一，
 * 以后换传输层（ofetch/ky）只改这一个文件。
 */

export type ApiErrorPayload = {
  statusCode?: number
  statusMessage?: string
  message?: string
  data?: unknown
}

export class ApiError extends Error {
  readonly statusCode: number
  readonly payload: ApiErrorPayload

  constructor(message: string, statusCode: number, payload: ApiErrorPayload) {
    super(message)
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.payload = payload
  }
}

function toApiError(error: unknown): ApiError {
  const err = error as { statusCode?: number; statusMessage?: string; data?: ApiErrorPayload }
  const payload = err.data ?? {}
  const message = payload.statusMessage || payload.message || err.statusMessage || '请求失败'
  return new ApiError(message, err.statusCode ?? payload.statusCode ?? 500, payload)
}

type RequestOptions = Parameters<typeof $fetch>[1]
type Body = Record<string, unknown> | FormData | string

/**
 * Nuxt 给 $fetch 注入了内部路由的类型推导；在通用封装里会触发 TS 的
 * 递归深度上限。这里只保留运行时行为，返回类型由调用方显式指定。
 */
const rawFetch = $fetch as unknown as (
  url: string,
  options?: RequestOptions,
) => Promise<unknown>

export async function request<T>(url: string, options?: RequestOptions): Promise<T> {
  try {
    const data = await rawFetch(url, options)
    return data as T
  } catch (error) {
    throw toApiError(error)
  }
}

export const http = {
  get: <T>(url: string, query?: Record<string, unknown>) => request<T>(url, { query }),
  post: <T>(url: string, body?: unknown) => request<T>(url, { method: 'POST', body: body as Body }),
  put: <T>(url: string, body?: unknown) => request<T>(url, { method: 'PUT', body: body as Body }),
  patch: <T>(url: string, body?: unknown) =>
    request<T>(url, { method: 'PATCH', body: body as Body }),
  del: <T>(url: string) => request<T>(url, { method: 'DELETE' }),
}
