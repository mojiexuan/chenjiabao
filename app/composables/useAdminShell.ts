import { ADMIN_NAV_FLAT, findAdminNavItem } from '#shared/utils/admin-nav'

import { adminDashboardApi, type DashboardData } from '~/api/admin/dashboard'

export type Crumb = { label: string; to?: string }

/** 当前页面自定义的面包屑尾节点（如文章标题），由页面通过 setPageCrumb 提供 */
const PAGE_CRUMB_KEY = 'admin:crumb'

/**
 * 后台外壳状态。侧栏折叠、移动端抽屉、面包屑、待办角标都在这。
 *
 * 抽成 composable 而不是塞进 layout：顶部栏、侧栏、页面三处都要读同一份状态，
 * 靠 props 逐层传会把组件耦合死。
 */
export function useAdminShell() {
  /** 桌面端侧栏折叠。存 localStorage，刷新后保持 */
  const collapsed = useState('admin:collapsed', () => false)
  /** 移动端抽屉 */
  const drawerOpen = useState('admin:drawer', () => false)

  const route = useRoute()

  /** 待处理数量。共享同一个 key，侧栏和仪表盘不会各请求一次 */
  const { data: stats, refresh: refreshStats } = useFetch<DashboardData>(
    adminDashboardApi.path,
    {
      key: 'admin-dashboard',
      // 后台是 ssr:false，server:false 免得多一次无意义的服务端请求
      server: false,
      // 切页面时不重复拉，由 refreshStats 显式刷新
      dedupe: 'defer',
    },
  )

  function badgeCount(key?: 'comments' | 'links'): number {
    if (!key) return 0
    return stats.value?.[key]?.pending ?? 0
  }

  /** 待办总数，顶部栏铃铛用 */
  const pendingTotal = computed(() => badgeCount('comments') + badgeCount('links'))

  function isActive(to: string): boolean {
    const path = route.path.replace(/\/+$/, '') || '/admin'
    // 仪表盘是所有后台路径的前缀，必须精确匹配，否则永远高亮
    if (to === '/admin') return path === '/admin'
    return path === to || path.startsWith(`${to}/`)
  }

  /** 面包屑：从导航树推导，页面可用 setPageCrumb 追加尾节点 */
  const pageCrumb = useState<string | null>(PAGE_CRUMB_KEY, () => null)

  const crumbs = computed<Crumb[]>(() => {
    const list: Crumb[] = [{ label: '后台', to: '/admin' }]
    const path = route.path.replace(/\/+$/, '') || '/admin'

    if (path === '/admin') return [{ label: '仪表盘' }]

    // 找到当前路径所属的分组标题，让面包屑体现层级而不是一条平路径
    const item = findAdminNavItem(path)
    if (item) {
      const isLeaf = item.to === path
      list.push({ label: item.label, to: isLeaf ? undefined : item.to })
    }

    if (pageCrumb.value) list.push({ label: pageCrumb.value })
    return list
  })

  function toggleCollapsed() {
    collapsed.value = !collapsed.value
    if (import.meta.client) localStorage.setItem('admin:collapsed', collapsed.value ? '1' : '0')
  }

  return {
    collapsed,
    drawerOpen,
    toggleCollapsed,
    isActive,
    badgeCount,
    pendingTotal,
    stats,
    refreshStats,
    crumbs,
  }
}

/**
 * 页面级面包屑尾节点。编辑页显示文章标题、相册页显示相册名。
 * 传 null 清空 —— 离开页面要清，否则会串到下一个页面。
 */
export function useAdminCrumb(label: MaybeRefOrGetter<string | null | undefined>) {
  const crumb = useState<string | null>(PAGE_CRUMB_KEY, () => null)

  watchEffect(() => {
    crumb.value = toValue(label) ?? null
  })

  onScopeDispose(() => {
    crumb.value = null
  })
}

/** 命令面板用：把后台页面也变成可搜索项 */
export function adminSearchTargets() {
  return ADMIN_NAV_FLAT.filter((i) => !i.hidden).map((i) => ({
    title: i.label,
    to: i.to,
    icon: i.icon,
    keywords: i.keywords ?? [],
  }))
}
