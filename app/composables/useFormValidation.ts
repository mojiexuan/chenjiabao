import type { ZodTypeAny, z } from 'zod'

type Errors = Record<string, string>

/**
 * 表单校验。用的是 shared/schemas 里那份 —— 和后端接口同一个 schema，
 * 所以前端提示与后端裁决不会出现「前端放过、后端拒绝」的错位。
 *
 * 前端校验只为了即时反馈，不是安全边界：后端仍会独立校验一遍。
 */
export function useFormValidation<T extends ZodTypeAny>(schema: T) {
  const errors = ref<Errors>({})

  /** 校验整个表单，失败时填充 errors 并返回 null */
  function validate(input: unknown): z.output<T> | null {
    const result = schema.safeParse(input)
    if (result.success) {
      errors.value = {}
      return result.data
    }
    errors.value = collect(result.error)
    return null
  }

  /** 单字段校验，用于 blur 时的即时提示 */
  function validateField(field: string, input: unknown) {
    const result = schema.safeParse(input)
    if (result.success) {
      Reflect.deleteProperty(errors.value, field)
      return
    }
    const issue = result.error.issues.find((i) => i.path.join('.') === field)
    if (issue) errors.value[field] = issue.message
    else Reflect.deleteProperty(errors.value, field)
  }

  /** 把后端返回的 issues 合并进来，服务端独有的规则也能定位到字段 */
  function applyServerErrors(err: unknown) {
    const issues = (err as { data?: { issues?: { path: string; message: string }[] } })?.data
      ?.issues
    if (!issues?.length) return false
    errors.value = Object.fromEntries(issues.map((i) => [i.path, i.message]))
    return true
  }

  function clear(field?: string) {
    if (field) Reflect.deleteProperty(errors.value, field)
    else errors.value = {}
  }

  const hasErrors = computed(() => Object.keys(errors.value).length > 0)

  return { errors, hasErrors, validate, validateField, applyServerErrors, clear }
}

function collect(error: z.ZodError): Errors {
  const out: Errors = {}
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_'
    // 同一字段可能触发多条规则，只留第一条，避免提示叠成一堆
    if (!(key in out)) out[key] = issue.message
  }
  return out
}
