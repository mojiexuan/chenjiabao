import { z } from 'zod'

/**
 * 前后端共用的校验原语。
 *
 * 规则只在这里写一遍：前端表单用它做即时反馈，后端接口用同一个 schema
 * 做最终裁决。后端永远不信前端 —— 前端校验只是体验，不是安全边界。
 */

/** 数据库自增主键 */
export const idSchema = z.coerce.number().int().positive('ID 不合法')

/** slug：小写字母数字连字符，也允许中文（会在服务端转拼音） */
export const slugSchema = z
  .string()
  .trim()
  .max(191, 'slug 最多 191 个字符')
  .regex(/^[\p{Script=Han}a-z0-9-]*$/u, 'slug 只能包含小写字母、数字、连字符或中文')

export const emailSchema = z.string().trim().toLowerCase().email('邮箱格式不对').max(191)

/** 6 位数字验证码 */
export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, '验证码是 6 位数字')

/** 十六进制颜色 */
export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, '颜色格式应为 #RRGGBB')

/** 必填的绝对地址：只允许 http(s)，避免 javascript:/data: 入库 */
export const urlSchema = (max = 500) =>
  z
    .string()
    .trim()
    .min(1, '链接不能为空')
    .max(max)
    .refine((v) => /^https?:\/\//i.test(v), '需要以 http:// 或 https:// 开头')

/** 社交账号可以是 http(s) 或 mailto */
export const socialUrlSchema = (max = 500) =>
  z
    .string()
    .trim()
    .min(1, '链接不能为空')
    .max(max)
    .refine((v) => /^(https?:\/\/|mailto:)/i.test(v), '需要 http(s) 或 mailto 链接')

/** 可选的绝对地址：允许留空，填了就必须是合法 http(s) 链接 */
export const optionalUrlSchema = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => !v || /^https?:\/\/\S+$/.test(v), '需要以 http:// 或 https:// 开头')
    .default('')

/** 排序权重 */
export const orderSchema = z.coerce.number().int().min(0).max(9999).default(0)

/** 列表分页。limit 必须有上限，否则一个请求就能把库拖垮 */
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

/** 搜索关键词。长度设限避免构造超长 ilike 拖慢查询 */
export const searchSchema = z.string().trim().max(100).optional()

/** 批量操作的 ID 列表。必须限制条数，否则一次请求能删空整张表 */
export const idListSchema = z
  .array(idSchema)
  .min(1, '请选择至少一项')
  .max(100, '一次最多处理 100 项')
