/**
 * 接口用的 schema 全部来自 shared/schemas —— 前端表单用的是同一份定义，
 * 校验规则不会两边各写一套然后慢慢漂移。
 *
 * 这个文件只做「搬运」，让 Nitro 的自动导入能在 handler 里直接用这些名字。
 */
export {
  profileInputSchema,
  sendCodeSchema,
  settingsInputSchema,
  verifyCodeSchema,
  commentInputSchema,
  linkApplySchema,
} from '#shared/schemas/account'

export {
  albumInputSchema,
  categoryInputSchema,
  friendLinkInputSchema,
  photoInputSchema,
  postInputSchema,
  projectInputSchema,
  socialInputSchema,
  tagInputSchema,
  timelineInputSchema,
  toolCategoryInputSchema,
  toolInputSchema,
  videoInputSchema,
  type PostInput,
  type ProjectInput,
  type TimelineInput,
} from '#shared/schemas/content'

export {
  idListSchema,
  idSchema,
  paginationSchema,
  searchSchema,
} from '#shared/schemas/common'
