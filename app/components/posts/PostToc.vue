<script setup lang="ts">
type TocItem = { id: string; text: string; level: number }

const props = withDefaults(
  defineProps<{
    items: TocItem[]
    /** 抽屉模式：移动端弹出层里用，样式和交互略有不同 */
    drawer?: boolean
  }>(),
  { drawer: false },
)

const emit = defineEmits<{ navigate: [] }>()

const activeId = ref('')
const progress = ref(0)
let observer: IntersectionObserver | null = null

/** 目录层级：h2 顶格，h3 缩进，更深的当 h3 处理避免缩进失控 */
function indentFor(level: number): string {
  if (level <= 2) return 'pl-3.5'
  return 'pl-7'
}

onMounted(() => {
  if (props.items.length < 2) return

  const headings = props.items
    .map((i) => document.getElementById(i.id))
    .filter((el): el is HTMLElement => Boolean(el))
  if (!headings.length) return

  observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      if (visible[0]) activeId.value = visible[0].target.id
    },
    // 顶部留出 header 高度，底部收窄让当前段落判定更准
    { rootMargin: '-80px 0px -70% 0px', threshold: [0, 1] },
  )
  headings.forEach((h) => observer!.observe(h))

  // 目录进度条：已读到第几项
  watchEffect(() => {
    const idx = props.items.findIndex((i) => i.id === activeId.value)
    progress.value = idx < 0 ? 0 : ((idx + 1) / props.items.length) * 100
  })
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})

/**
 * 平滑滚动到目标。用 scrollIntoView 而不是改 hash ——
 * 改 hash 会在历史里堆一串记录，返回键要按很多次才能退出文章。
 */
function jumpTo(id: string, e: MouseEvent) {
  const el = document.getElementById(id)
  if (!el) return
  e.preventDefault()

  // 页头高度（--header-h）之外再留 24px 呼吸，标题不会贴着页头底边
  const headerH = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--header-h'),
  )
  const offset = (headerH ? headerH * 16 : 64) + 24
  const top = el.getBoundingClientRect().top + window.scrollY - offset
  window.scrollTo({ top, behavior: 'smooth' })
  activeId.value = id
  // 地址栏仍然更新，方便复制分享带锚点的链接
  history.replaceState(null, '', `#${id}`)
  emit('navigate')
}
</script>

<template>
  <nav
    v-if="items.length >= 2"
    aria-label="文章目录"
    :class="drawer ? '' : 'sticky top-24 max-h-[calc(100dvh-8rem)] overflow-y-auto pr-2'"
  >
    <div class="mb-4 flex items-center justify-between gap-2">
      <p class="eyebrow">目录 / Contents</p>
      <span class="eyebrow tabular-nums">{{ pad2(Math.round(progress)) }}%</span>
    </div>

    <!-- 阅读进度：目录自身的进度条，比顶部那条更贴近「读到哪一节」 -->
    <div class="mb-4 h-px w-full bg-hairline">
      <div
        class="h-px bg-[var(--fg)] transition-[width] duration-500 ease-out"
        :style="{ width: `${progress}%` }"
      />
    </div>

    <ul class="space-y-0.5 text-sm">
      <li v-for="item in items" :key="item.id">
        <!-- 当前节：前面一个朱砂小点 + 文字转正文色。不用整条色块，安静一点 -->
        <a
          :href="`#${item.id}`"
          :class="[
            'relative block py-1.5 leading-snug transition-colors duration-300',
            indentFor(item.level),
            item.level > 2 && 'text-[13px]',
            activeId === item.id ? 'text-body' : 'text-faint hover:text-body',
          ]"
          @click="jumpTo(item.id, $event)"
        >
          <span
            :class="[
              'absolute left-0 top-[0.8em] size-1.5 rounded-full bg-accent transition-[opacity,scale] duration-300',
              activeId === item.id ? 'scale-100 opacity-100' : 'scale-0 opacity-0',
            ]"
            aria-hidden="true"
          />
          {{ item.text }}
        </a>
      </li>
    </ul>
  </nav>
</template>
