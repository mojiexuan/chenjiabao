import type { AsyncData } from '#app'

type PageResponse<T> = Pick<
  AsyncData<T, { statusCode?: number }>,
  'data' | 'error' | 'status' | 'refresh'
>

/** 页面只转发合法的 HTTP 错误码，避免将接口地址、数据库错误等细节写入错误页。 */
function pageError(code?: number) {
  const statusCode = code && Number.isInteger(code) && code >= 400 && code < 600 ? code : 500
  return createError({
    statusCode,
    message: statusCode === 404 ? '页面不存在' : '页面加载失败',
    fatal: true,
  })
}

/** 仅用于已 await 的页面主请求。合法的空列表照常展示，辅助模块仍可独立降级。 */
export function usePageData<T>({ data, error, status, refresh }: PageResponse<T>) {
  const initial = data.value
  if (error.value || initial == null) throw pageError(error.value?.statusCode)

  // 客户端翻页、切换筛选或手动刷新时不会重新执行页面 setup。
  if (import.meta.client) {
    watch(status, (state) => {
      if (state === 'error' || (state === 'success' && data.value == null)) {
        showError(pageError(error.value?.statusCode))
      }
    })
  }

  // 请求失败时 Nuxt 会清空 data，错误页接管前仍需让原页面的 SEO 和模板安全读取。
  return { data: computed(() => data.value ?? initial), refresh }
}
