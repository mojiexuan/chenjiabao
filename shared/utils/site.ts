export const NAV_ITEMS = [
  { to: '/posts', label: '文章' },
  { to: '/projects', label: '项目' },
  { to: '/videos', label: '视频' },
  { to: '/gallery', label: '影像' },
  { to: '/links', label: '友链' },
  { to: '/about', label: '关于' },
] as const

// 站点名称、描述等文案已移到后台设置，见 shared/utils/settings.ts
export const SITE_DEFAULTS = {
  postsPerPage: 10,
  photosLimit: 48,
} as const
