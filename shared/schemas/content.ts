import { z } from 'zod'

import {
  hexColorSchema,
  idSchema,
  optionalUrlSchema,
  orderSchema,
  slugSchema,
  urlSchema,
} from './common'
import { DEFAULT_CATEGORY_COLOR } from '../constants/site'

/** 内容类实体的输入校验。前端表单与后端接口共用。 */

export const postInputSchema = z.object({
  title: z.string().trim().min(1, '标题不能为空').max(255, '标题最多 255 个字'),
  slug: slugSchema.optional(),
  excerpt: z.string().trim().max(500, '摘要最多 500 个字').optional(),
  content: z.string().min(1, '内容不能为空'),
  /** 主封面。卡片、OG 图、RSS 都用它，所以单独存在 posts 表上 */
  coverImage: z.string().trim().max(500).optional(),
  /**
   * 详情页横幅的附加封面（第二张起）。
   * 上限 8 张 —— 横幅是轮播，再多也没人看得完，而且每张都要下载。
   */
  extraCovers: z
    .array(
      z.object({
        url: z.string().trim().min(1).max(500),
        width: z.coerce.number().int().positive().nullish(),
        height: z.coerce.number().int().positive().nullish(),
      }),
    )
    .max(8, '附加封面最多 8 张')
    .default([]),
  status: z.enum(['draft', 'published'], { message: '状态只能是草稿或发布' }),
  featured: z.boolean().default(false),
  categoryId: z.coerce.number().int().positive().nullish(),
  publishedAt: z.string().datetime({ offset: true }).nullish().or(z.literal('')),
  seoTitle: z.string().trim().max(255).optional(),
  seoDescription: z.string().trim().max(500).optional(),
  ogImage: z.string().trim().max(500).optional(),
  tagNames: z.string().max(500, '标签太多了').optional(),
})

export type PostInput = z.infer<typeof postInputSchema>

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, '名称不能为空').max(100, '名称最多 100 个字'),
  slug: slugSchema.optional(),
  description: z.string().trim().max(500).optional(),
  color: hexColorSchema.default(DEFAULT_CATEGORY_COLOR),
  order: orderSchema,
})

export const tagInputSchema = z.object({
  name: z.string().trim().min(1, '标签名不能为空').max(60, '标签名最多 60 个字'),
})

export const videoInputSchema = z.object({
  title: z.string().trim().min(1, '标题不能为空').max(255),
  slug: slugSchema.optional(),
  description: z.string().trim().max(2000).optional(),
  provider: z.enum(['bilibili', 'youtube', 'self'], { message: '来源不合法' }),
  videoUrl: z.string().trim().min(1, '视频地址不能为空').max(500),
  thumbnail: z.string().trim().max(500).optional(),
  duration: z.coerce.number().int().min(0).max(86400).nullish(),
  visible: z.boolean().default(true),
  order: orderSchema,
})

export const albumInputSchema = z.object({
  title: z.string().trim().min(1, '标题不能为空').max(255),
  slug: slugSchema.optional(),
  description: z.string().trim().max(2000).optional(),
  coverImage: z.string().trim().max(500).optional(),
  visible: z.boolean().default(true),
  order: orderSchema,
})

export const photoInputSchema = z.object({
  url: urlSchema(),
  width: z.coerce.number().int().positive(),
  height: z.coerce.number().int().positive(),
  caption: z.string().trim().max(300).optional(),
  location: z.string().trim().max(120).optional(),
})

export const socialInputSchema = z.object({
  platform: z.string().trim().min(1, '平台标识不能为空').max(60),
  label: z.string().trim().min(1, '显示名称不能为空').max(100),
  url: z.string().trim().min(1, '链接不能为空').max(500),
  icon: z.string().trim().min(1, '图标不能为空').max(60),
  visible: z.boolean().default(true),
  order: orderSchema,
})

/** 关于页时间线：后台把年/月/日/时/分/秒拼成 ISO 时间提交。 */
export const timelineInputSchema = z.object({
  occurredAt: z.string().trim().datetime({ offset: true }),
  title: z.string().trim().min(1, '标题不能为空').max(255, '标题最多 255 个字'),
  description: z.string().trim().max(1000, '描述最多 1000 个字').default(''),
})

export type TimelineInput = z.infer<typeof timelineInputSchema>

export const toolCategoryInputSchema = z.object({
  name: z.string().trim().min(1, '分类名不能为空').max(60, '分类名最多 60 个字'),
  order: orderSchema,
})

export type ToolCategoryInput = z.infer<typeof toolCategoryInputSchema>

export const toolInputSchema = z.object({
  name: z.string().trim().min(1, '工具名不能为空').max(100, '工具名最多 100 个字'),
  categoryId: idSchema,
  order: orderSchema,
})

export type ToolInput = z.infer<typeof toolInputSchema>



export const friendLinkInputSchema = z.object({
  name: z.string().trim().min(1, '名称不能为空').max(100),
  url: urlSchema(),
  avatar: optionalUrlSchema(),
  description: z.string().trim().max(300, '描述最多 300 个字').optional(),
  order: orderSchema,
})

/**
 * 外部项目。技术栈前端是一个逗号分隔的输入框，这里统一成「A, B, C」：
 * 中英文逗号、顿号都认，去空、去重、最多 8 个 —— 展示层直接 split(', ') 就行。
 */
export const projectInputSchema = z.object({
  name: z.string().trim().min(1, '项目名不能为空').max(100),
  description: z.string().trim().max(300, '简介最多 300 个字').default(''),
  url: urlSchema(),
  repoUrl: optionalUrlSchema(),
  coverImage: optionalUrlSchema(),
  techStack: z
    .string()
    .max(400)
    .default('')
    .transform((v) =>
      [...new Set(v.split(/[,，、]/).map((s) => s.trim()).filter(Boolean))]
        .slice(0, 8)
        .join(', '),
    )
    .pipe(z.string().max(200, '技术栈太长了')),
  // 输入框清空后传来的是空串，coerce 会把它变成 0，所以先把空值收成 null 再校验
  year: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? null : v),
    z.coerce.number().int().min(1990, '年份不对').max(2100, '年份不对').nullable(),
  ),
  featured: z.boolean().default(false),
  visible: z.boolean().default(true),
  order: orderSchema,
})

export type ProjectInput = z.infer<typeof projectInputSchema>
