/** 社交账号的可写字段。表单值直接对应表结构，没有需要归一的空串。 */
export type SocialLinkValues = {
  platform: string
  label: string
  url: string
  icon: string
  visible: boolean
  order: number
}
