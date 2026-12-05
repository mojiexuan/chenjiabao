/** 顶部/移动端/页脚共用的一级导航。顺序就是展示顺序。 */
export const NAV_ITEMS = [
  { to: '/posts', label: '文章' },
  { to: '/projects', label: '项目' },
  { to: '/videos', label: '视频' },
  { to: '/gallery', label: '影像' },
  { to: '/links', label: '友链' },
  { to: '/about', label: '关于' },
] as const

/** 分页、图片数量这类站点级默认值。 */
export const SITE_DEFAULTS = {
  postsPerPage: 10,
  photosLimit: 48,
} as const

/**
 * 分类色的默认值，和 --accent-bright（--color-clay）同色。
 * 只作为新建分类的初始值；改色是数据操作，不跟着主题变。
 */
export const DEFAULT_CATEGORY_COLOR = '#D97757'
