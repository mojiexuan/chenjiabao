import { z } from 'zod'

import { codeSchema, emailSchema, optionalUrlSchema } from './common'

/** 账号与站点设置相关的输入校验 */

export const sendCodeSchema = z.object({
  email: emailSchema,
})

export const verifyCodeSchema = z.object({
  email: emailSchema,
  code: codeSchema,
})

/** 个人资料。邮箱和角色不可改 —— 邮箱是登录凭据，角色只由系统分配 */
export const profileInputSchema = z.object({
  name: z.string().trim().min(1, '昵称不能为空').max(30, '昵称最多 30 个字'),
  avatar: optionalUrlSchema(),
  bio: z.string().trim().max(200, '简介最多 200 个字').default(''),
})

/**
 * 站点设置。全部字段可选，只更新传上来的键。
 * analyticsScript 是原样注入页面的 HTML —— 只有超管能改。
 */
export const settingsInputSchema = z
  .object({
    siteName: z.string().trim().min(1, '站点名称不能为空').max(60),
    siteDescription: z.string().trim().max(300),
    siteUrl: optionalUrlSchema(200),
    siteKeywords: z.string().trim().max(300),
    authorName: z.string().trim().max(60),
    authorBio: z.string().trim().max(500),
    heroMotto: z.string().trim().max(100),
    heroIntro: z.string().trim().max(500),
    aboutIntro: z.string().trim().max(500),
    aboutPreface: z.string().trim().max(4000),
    defaultOgImage: optionalUrlSchema(),
    footerTagline: z.string().trim().max(300),
    footerText: z.string().trim().max(200),
    icpNumber: z.string().trim().max(60),
    icpUrl: optionalUrlSchema(200),
    policeNumber: z.string().trim().max(60),
    policeUrl: optionalUrlSchema(200),
    commentsEnabled: z.boolean(),
    commentsRequireApproval: z.boolean(),
    linkApplyEnabled: z.boolean(),
    notifyEmail: z
      .string()
      .trim()
      .max(191)
      .refine((v) => !v || z.string().email().safeParse(v).success, '邮箱格式不对'),
    analyticsScript: z.string().max(4000, '统计代码超过 4000 字了'),
  })
  .partial()

/** 蜜罐字段：真人看不到，机器人会填。填了就当校验失败处理 */
const honeypot = z.string().max(0, '提交被拒绝').optional()

/** 评论。游客必须填昵称邮箱，登录用户由服务端从会话取值（不信前端传的） */
export const commentInputSchema = z.object({
  postId: z.coerce.number().int().positive(),
  parentId: z.coerce.number().int().positive().nullish(),
  authorName: z.string().trim().min(1, '请填写昵称').max(30, '昵称最多 30 个字').optional(),
  authorEmail: z.string().trim().email('邮箱格式不对').max(191).optional(),
  authorWebsite: z
    .string()
    .trim()
    .url('网址格式不对')
    .max(300)
    .optional()
    .or(z.literal('')),
  content: z.string().trim().min(2, '内容太短了').max(2000, '内容超过 2000 字了'),
  nickname: honeypot,
})

/** 友链申请 */
export const linkApplySchema = z.object({
  name: z.string().trim().min(1, '请填写站点名称').max(50),
  url: z.string().trim().url('网址格式不对').max(300),
  avatar: z.string().trim().url('头像地址格式不对').max(300).optional().or(z.literal('')),
  description: z.string().trim().min(2, '介绍太短了').max(120, '介绍控制在 120 字以内'),
  contactEmail: z.string().trim().email('邮箱格式不对').max(191),
  nickname: honeypot,
})
