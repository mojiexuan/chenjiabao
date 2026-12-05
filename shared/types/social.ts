/** 公开社交账号：只下发页面上真正要渲染的字段。 */
export type SocialLinkPublic = {
  id: number
  platform: string
  label: string
  url: string
  icon: string
}

/** 后台社交账号行：完整字段，编辑表单要回填 visible/order。 */
export type AdminSocialLinkRow = {
  id: number
  platform: string
  label: string
  url: string
  icon: string
  qrcode: string | null
  visible: boolean
  order: number
}
