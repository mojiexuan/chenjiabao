/**
 * 站点设置的单一事实来源：键、类型、默认值都收在这里。
 * 数据库 site_settings 是 key/value(text) 结构，布尔值以 '1'/'0' 存。
 */
export type SiteSettings = {
  /* 基本信息 */
  siteName: string
  siteDescription: string
  /** 空字符串表示沿用环境变量 NUXT_PUBLIC_SITE_URL */
  siteUrl: string
  siteKeywords: string
  authorName: string
  authorBio: string

  /* 关于页 */
  /** 关于页标题下方的导语；留空回落到 authorBio / siteDescription */
  aboutIntro: string
  /** 关于页自述正文，空行分段 */
  aboutPreface: string

  /* SEO 与分享 */
  defaultOgImage: string

  /* 页脚与备案 */
  /**
   * 页脚站名下面那段话。留空则回落到 siteDescription。
   * 单独一个键是因为首页口号和页脚这段的用途不一样 ——
   * 前者要短促有力，后者可以是一句想留给读者的话，共用一个值会互相将就。
   */
  footerTagline: string
  footerText: string
  icpNumber: string
  icpUrl: string
  policeNumber: string
  policeUrl: string

  /* 功能开关 */
  commentsEnabled: boolean
  commentsRequireApproval: boolean
  linkApplyEnabled: boolean

  /* 仅服务端可见 */
  notifyEmail: string
  analyticsScript: string
}

/** 会随 SSR payload 下发到浏览器的键。notifyEmail / analyticsScript 不在其中。 */
export const PUBLIC_SETTING_KEYS = [
  'siteName',
  'siteDescription',
  'siteUrl',
  'siteKeywords',
  'authorName',
  'authorBio',
  'aboutIntro',
  'aboutPreface',
  'defaultOgImage',
  'footerTagline',
  'footerText',
  'icpNumber',
  'icpUrl',
  'policeNumber',
  'policeUrl',
  'commentsEnabled',
  'commentsRequireApproval',
  'linkApplyEnabled',
] as const satisfies readonly (keyof SiteSettings)[]

export type PublicSiteSettings = Pick<SiteSettings, (typeof PUBLIC_SETTING_KEYS)[number]>

export const SETTING_DEFAULTS: SiteSettings = {
  siteName: '码界轩',
  siteDescription: '代码笔墨，心若星河，创意通灵。',
  siteUrl: '',
  siteKeywords: '',
  // 留空则回落到站点名，具体署名在后台设置里填
  authorName: '',
  authorBio: '',
  // 留空则关于页沿用作者简介；单独配置是为了让导语和个人简介可以不一样
  aboutIntro: '',
  aboutPreface: `这里是码界轩。一个喜欢把东西做出来的人的自留地 —— 写代码、拍照片、剪视频，本质上都是同一件事：把脑子里的想法变成看得见的东西。

文章区放技术笔记和一些没想透的念头，影像区放我拍的照片，视频区放剪的片子。没有算法推荐，没有热榜，只有我自己觉得值得留下来的内容。

如果你也在做类似的事，欢迎交换友链，或者直接给我发邮件聊聊。`,
  defaultOgImage: '',
  footerTagline: '与亲近之人不要说气话，不要说反话，不要不说话。',
  footerText: '用 Nuxt 与 GSAP 构建',
  icpNumber: '',
  icpUrl: 'https://beian.miit.gov.cn/',
  policeNumber: '',
  policeUrl: '',
  commentsEnabled: true,
  commentsRequireApproval: true,
  linkApplyEnabled: true,
  notifyEmail: '',
  analyticsScript: '',
}

const BOOLEAN_KEYS = ['commentsEnabled', 'commentsRequireApproval', 'linkApplyEnabled'] as const

export function isBooleanSettingKey(key: string): key is (typeof BOOLEAN_KEYS)[number] {
  return (BOOLEAN_KEYS as readonly string[]).includes(key)
}

/** 数据库存的都是 text，按键的类型转回来 */
export function parseSettingValue(key: keyof SiteSettings, raw: string | null) {
  if (isBooleanSettingKey(key)) return raw === '1'
  return raw ?? SETTING_DEFAULTS[key]
}

export function serializeSettingValue(value: string | boolean) {
  return typeof value === 'boolean' ? (value ? '1' : '0') : value
}

/**
 * 公安备案的跳转地址。后台填了就用填的；没填就从备案号里取出 14 位编号，
 * 拼成全国互联网安全管理服务平台的查询页 —— 管理规定要求备案号可点击跳转到查询结果，
 * 大多数人只会去抄号码，不会去找这个链接。号码里抽不出编号时返回空串，前台只显示文字。
 */
export function policeQueryUrl(number: string, explicit?: string | null): string {
  if (explicit) return explicit
  const code = number.match(/\d{10,}/)?.[0]
  return code ? `https://beian.mps.gov.cn/#/query/webSearch?code=${code}` : ''
}

export function pickPublicSettings(all: SiteSettings): PublicSiteSettings {
  const out = {} as Record<string, unknown>
  for (const key of PUBLIC_SETTING_KEYS) out[key] = all[key]
  return out as PublicSiteSettings
}
