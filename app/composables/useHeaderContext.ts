/**
 * 页头的「上下文条」。
 *
 * 文章页往里塞返回按钮和标题，滚过某个元素后顶部栏切换成它。
 * 做成 composable 而不是让 SiteHeader 去判断当前路由 ——
 * 否则每加一种页面就要改一次页头，页头会慢慢变成一堆 if。
 *
 * 页面只负责「我有这些上下文」和「什么时候该显示」，页头只负责渲染。
 */
export type HeaderContext = {
  /** 返回目标，留空则不显示返回按钮 */
  backTo?: string
  backLabel?: string
  /** 顶部栏显示的标题 */
  title: string
}

export function useHeaderContext() {
  const context = useState<HeaderContext | null>('header:context', () => null)
  /** 是否切换到上下文态。由页面根据滚动位置控制 */
  const active = useState('header:context-active', () => false)

  return { context, active }
}

/** 页头高度，和 CSS 的 --header-h 同源；读不到就退回 64px */
function headerHeight() {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--header-h')
  return Number.parseFloat(raw) * (raw.includes('rem') ? 16 : 1) || 64
}

/**
 * 绑定一个「哨兵」元素：它被页头遮住之后激活上下文条。
 *
 * 实现上不用 IntersectionObserver，而是量出哨兵在文档里的位置换成滚动阈值，
 * 再拿它和当前 scrollY 比。原因是 IO 只在「跨越边界」的那一刻回调一次，
 * 而回调可能落在滚动的中途 —— 那一帧读到的 rect 还没过界，
 * 状态就按错的值定住了，之后再没有回调来纠正（实测 scrollTo 必现，滚轮偶发）。
 * 阈值比较每次滚动都重算，不依赖回调时机。
 */
export function useHeaderContextOn(
  sentinel: Ref<HTMLElement | { $el?: unknown } | null>,
  ctx: MaybeRefOrGetter<HeaderContext | null>,
) {
  const { context, active } = useHeaderContext()

  watchEffect(() => {
    context.value = toValue(ctx)
  })

  /*
   * 哨兵可能是组件（如 NuxtLink）而不是原生元素 —— 那种情况下 ref 拿到的是
   * 组件实例，得取 $el 才是 DOM 节点。不做这层转换会静默失效：
   * 量不到元素就没有阈值，页头永远不切换。
   */
  function resolveEl(): Element | null {
    const raw = sentinel.value
    if (!raw) return null
    if (raw instanceof Element) return raw
    const el = (raw as { $el?: unknown }).$el
    return el instanceof Element ? el : null
  }

  /**
   * 哨兵底边在文档中的绝对位置，减去页头高度 —— 越过这个滚动量它就被完全遮住了。
   * null 表示还没量到（元素不在或没挂载）。
   */
  const threshold = ref<number | null>(null)

  function measure() {
    const el = resolveEl()
    if (!el) {
      threshold.value = null
      return
    }
    const rect = el.getBoundingClientRect()
    threshold.value = Math.max(0, rect.bottom + window.scrollY - headerHeight())
  }

  const { y } = useWindowScroll()

  watchEffect(() => {
    active.value = threshold.value !== null && y.value > threshold.value
  })

  onMounted(() => {
    measure()
    if (threshold.value === null) {
      console.warn('[useHeaderContextOn] sentinel 没解析到元素，页头切换会失效')
    }

    /*
     * 布局会变：字体和封面图加载完、窗口缩放、标题换行数变化都会挪动哨兵。
     * 观察 body 而不是哨兵自己 —— 哨兵自身高度不变，
     * 变的是它上面的内容把它往下推。
     */
    useResizeObserver(document.body, () => measure())
  })

  onBeforeUnmount(() => {
    // 离开页面要清掉，否则会串到下一个页面的页头上
    context.value = null
    active.value = false
  })
}
