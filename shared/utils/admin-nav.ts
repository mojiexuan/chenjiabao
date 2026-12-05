/**
 * 后台导航树 —— 侧边栏、面包屑、命令面板、移动端抽屉都读这一份。
 *
 * 加一个后台页面只需要在这里加一条：侧栏出现入口、面包屑自动有名字、
 * 搜索也能跳过去。不用改四个地方。
 */

export type AdminNavItem = {
  /** 路由路径，同时作为面包屑的匹配键 */
  to: string
  label: string
  icon: string
  /** 侧栏红点读的字段名，对应 /api/admin/dashboard 的返回结构 */
  badge?: 'comments' | 'links'
  /** 详情页等不出现在侧栏、但需要面包屑名字的路由 */
  hidden?: boolean
  /** 命令面板里的补充关键词，方便用中文别名搜到 */
  keywords?: string[]
}

export type AdminNavGroup = {
  label: string
  items: AdminNavItem[]
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    label: '概览',
    items: [
      {
        to: '/admin',
        label: '仪表盘',
        icon: 'lucide:layout-dashboard',
        keywords: ['首页', 'dashboard'],
      },
    ],
  },
  {
    label: '内容',
    items: [
      { to: '/admin/posts', label: '文章', icon: 'lucide:file-text', keywords: ['博客', 'post'] },
      { to: '/admin/posts/new', label: '写文章', icon: 'lucide:pen-line', hidden: true },
      { to: '/admin/categories', label: '分类', icon: 'lucide:folder-tree' },
      { to: '/admin/tags', label: '标签', icon: 'lucide:tags' },
      { to: '/admin/videos', label: '视频', icon: 'lucide:video' },
      { to: '/admin/albums', label: '相册', icon: 'lucide:image', keywords: ['影像', '图片墙'] },
      {
        to: '/admin/projects',
        label: '项目',
        icon: 'lucide:boxes',
        keywords: ['作品', '外部链接', 'project'],
      },
      { to: '/admin/media', label: '媒体库', icon: 'lucide:folder-open', keywords: ['文件', '上传'] },
      {
        to: '/admin/timeline',
        label: '时间线',
        icon: 'lucide:milestone',
        keywords: ['关于', '节点', 'about', 'timeline'],
      },
      {
        to: '/admin/toolbox',
        label: '工具箱',
        icon: 'lucide:wrench',
        keywords: ['工具', '技能', '关于', 'toolbox'],
      },
    ],
  },
  {
    label: '社区',
    items: [
      {
        to: '/admin/comments',
        label: '评论',
        icon: 'lucide:message-square',
        badge: 'comments',
        keywords: ['审核', '留言'],
      },
      { to: '/admin/users', label: '用户', icon: 'lucide:users', keywords: ['账号', '成员'] },
      { to: '/admin/links', label: '友链', icon: 'lucide:link-2', badge: 'links' },
    ],
  },
  {
    label: '系统',
    items: [
      { to: '/admin/socials', label: '社交账号', icon: 'lucide:share-2' },
      {
        to: '/admin/settings',
        label: '站点设置',
        icon: 'lucide:settings',
        keywords: ['配置', '备案', '统计'],
      },
    ],
  },
]

/** 扁平化后的全部节点，按路径长度倒序 —— 匹配时先命中最具体的那条 */
export const ADMIN_NAV_FLAT: AdminNavItem[] = ADMIN_NAV.flatMap((g) => g.items).sort(
  (a, b) => b.to.length - a.to.length,
)

/** 只出现在侧栏的节点 */
export const ADMIN_NAV_VISIBLE: AdminNavGroup[] = ADMIN_NAV.map((g) => ({
  ...g,
  items: g.items.filter((i) => !i.hidden),
}))

/** 按路径找导航节点。`/admin/posts/12` 会命中 `/admin/posts` */
export function findAdminNavItem(path: string): AdminNavItem | undefined {
  const clean = path.replace(/\/+$/, '') || '/admin'
  return ADMIN_NAV_FLAT.find((i) => i.to === clean || clean.startsWith(`${i.to}/`))
}
