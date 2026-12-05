<script setup lang="ts">
import { NAV_ITEMS } from '#shared/constants/site'

type Item = {
  id: string
  group: string
  label: string
  sub?: string
  icon: string
  run: () => void | Promise<void>
}

const { open, hide } = useCommandPalette()
const { loggedIn, isAdmin } = useAuth()
const { toggle: toggleTheme } = useTheme()
const router = useRouter()
const route = useRoute()

const q = ref('')
const active = ref(0)
const inputEl = ref<HTMLInputElement | null>(null)
const listEl = ref<HTMLElement | null>(null)

type SearchResult = {
  posts: { slug: string; title: string; excerpt: string | null }[]
  videos: { slug: string; title: string }[]
  albums: { slug: string; title: string }[]
}
const results = ref<SearchResult>({ posts: [], videos: [], albums: [] })
const searching = ref(false)

// 每次按键都打接口太吵，等手停下来再发
const runSearch = useDebounceFn(async (term: string) => {
  if (!term.trim()) {
    results.value = { posts: [], videos: [], albums: [] }
    searching.value = false
    return
  }
  try {
    results.value = await $fetch<SearchResult>('/api/search', { query: { q: term } })
  } catch {
    results.value = { posts: [], videos: [], albums: [] }
  } finally {
    searching.value = false
  }
}, 220)

watch(q, (term) => {
  searching.value = Boolean(term.trim())
  runSearch(term)
})

/** router.push 的返回值带 NavigationFailure，这里吞掉只暴露 void */
async function go(to: string): Promise<void> {
  hide()
  await router.push(to)
}

/** 静态导航项。有输入时按标签做本地模糊过滤，没输入时全列出来。 */
const navItems = computed<Item[]>(() => {
  const base: Item[] = NAV_ITEMS.map((n) => ({
    id: `nav:${n.to}`,
    group: '前往',
    label: n.label,
    icon: 'lucide:arrow-right',
    run: () => go(n.to),
  }))
  base.unshift({
    id: 'nav:/',
    group: '前往',
    label: '首页',
    icon: 'lucide:home',
    run: () => go('/'),
  })

  const term = q.value.trim().toLowerCase()
  return term ? base.filter((i) => i.label.toLowerCase().includes(term)) : base
})

const actionItems = computed<Item[]>(() => {
  const list: Item[] = [
    {
      id: 'act:theme',
      group: '操作',
      label: '切换深浅色',
      icon: 'lucide:sun-moon',
      run: () => {
        toggleTheme()
        hide()
      },
    },
    {
      id: 'act:rss',
      group: '操作',
      label: '订阅 RSS',
      icon: 'lucide:rss',
      run: () => {
        hide()
        window.open('/rss.xml', '_blank', 'noopener')
      },
    },
  ]

  if (isAdmin.value) {
    list.push({
      id: 'act:admin',
      group: '操作',
      label: '进入管理后台',
      icon: 'lucide:layout-dashboard',
      run: () => go('/admin'),
    })
  }

  list.push(
    loggedIn.value
      ? {
          id: 'act:me',
          group: '操作',
          label: '个人中心',
          icon: 'lucide:user',
          run: () => go('/me'),
        }
      : {
          id: 'act:login',
          group: '操作',
          label: '登录 / 注册',
          icon: 'lucide:log-in',
          run: () => go(`/login?from=${encodeURIComponent(route.fullPath)}`),
        },
  )

  const term = q.value.trim().toLowerCase()
  return term ? list.filter((i) => i.label.toLowerCase().includes(term)) : list
})

/**
 * 后台页面也进搜索。只对超管可见 —— 普通用户搜到了也进不去，
 * 列出来只是暴露站点结构。导航树来自 shared/utils/admin-nav。
 */
const adminItems = computed<Item[]>(() => {
  if (!isAdmin.value) return []

  const term = q.value.trim().toLowerCase()
  return adminSearchTargets()
    .filter(
      (t) =>
        !term ||
        t.title.toLowerCase().includes(term) ||
        t.keywords.some((k) => k.toLowerCase().includes(term)),
    )
    .map((t) => ({
      id: `admin:${t.to}`,
      group: '后台',
      label: t.title,
      icon: t.icon,
      run: () => go(t.to),
    }))
})

const contentItems = computed<Item[]>(() => [
  ...results.value.posts.map((p) => ({
    id: `post:${p.slug}`,
    group: '文章',
    label: p.title,
    sub: p.excerpt ?? undefined,
    icon: 'lucide:file-text',
    run: () => go(`/posts/${p.slug}`),
  })),
  ...results.value.videos.map((v) => ({
    id: `video:${v.slug}`,
    group: '视频',
    label: v.title,
    icon: 'lucide:video',
    run: () => go('/videos'),
  })),
  ...results.value.albums.map((a) => ({
    id: `album:${a.slug}`,
    group: '影像',
    label: a.title,
    icon: 'lucide:image',
    run: () => go(`/gallery/${a.slug}`),
  })),
])

// 内容排在前面：有输入时用户大概率是在找内容而不是找导航
const items = computed<Item[]>(() => [
  ...contentItems.value,
  ...navItems.value,
  ...adminItems.value,
  ...actionItems.value,
])

/** 渲染用：把扁平列表按 group 切成段，同时保留全局下标供高亮比对 */
const sections = computed(() => {
  const out: { group: string; items: { item: Item; index: number }[] }[] = []
  items.value.forEach((item, index) => {
    const last = out.at(-1)
    if (last?.group === item.group) last.items.push({ item, index })
    else out.push({ group: item.group, items: [{ item, index }] })
  })
  return out
})

// 结果变了就把高亮拉回第一项，否则会指向已经不存在的下标
watch(items, () => {
  active.value = 0
})

function move(delta: number) {
  const n = items.value.length
  if (!n) return
  // 循环选择：到底了回到顶部
  active.value = (active.value + delta + n) % n
  scrollActiveIntoView()
}

function scrollActiveIntoView() {
  nextTick(() => {
    listEl.value
      ?.querySelector<HTMLElement>(`[data-index="${active.value}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  })
}

async function runActive() {
  const item = items.value[active.value]
  if (item) await item.run()
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    move(1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    move(-1)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    runActive()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    hide()
  }
}

// 打开时清空上次的输入并聚焦
watch(open, (isOpen) => {
  if (!isOpen) return
  q.value = ''
  active.value = 0
  results.value = { posts: [], videos: [], albums: [] }
  nextTick(() => inputEl.value?.focus())
})

// 面板开着时锁掉背景滚动
watch(open, (isOpen) => {
  if (!import.meta.client) return
  document.body.style.overflow = isOpen ? 'hidden' : ''
})

onBeforeUnmount(() => {
  if (import.meta.client) document.body.style.overflow = ''
})
</script>

<template>
  <ClientOnly>
    <Teleport to="body">
      <Transition
        enter-from-class="opacity-0"
        enter-active-class="motion-safe:transition motion-safe:duration-200"
        leave-to-class="opacity-0"
        leave-active-class="motion-safe:transition motion-safe:duration-150"
      >
        <div
          v-if="open"
          class="fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[12vh]"
          role="dialog"
          aria-modal="true"
          aria-label="命令面板"
        >
          <!-- 遮罩点击关闭。aria-hidden 是因为它只是视觉层，Esc 才是无障碍路径 -->
          <div
            aria-hidden="true"
            class="absolute inset-0 cursor-close bg-[var(--fg)]/30 backdrop-blur-sm"
            @click="hide()"
          />

          <div
            class="relative w-full max-w-xl overflow-hidden rounded-[var(--radius-panel)] border border-[var(--line-strong)] bg-page motion-safe:animate-[cmdk-in_220ms_cubic-bezier(0.16,1,0.3,1)]"
          >
            <div class="flex items-center gap-3 border-b border-[var(--line-strong)] px-5">
              <Icon
                :name="searching ? 'lucide:loader-2' : 'lucide:search'"
                :class="['size-4 shrink-0 text-faint', searching && 'animate-spin']"
              />
              <input
                ref="inputEl"
                v-model="q"
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls="cmdk-list"
                :aria-activedescendant="`cmdk-item-${active}`"
                placeholder="搜索文章、视频、影像，或跳转页面…"
                class="h-16 flex-1 bg-transparent font-serif text-lg outline-none placeholder:font-sans placeholder:text-sm placeholder:text-faint"
                @keydown="onKeydown"
              />
              <kbd
                class="hidden shrink-0 rounded-full border border-[var(--line-strong)] px-2 py-0.5 font-mono text-[10px] text-faint sm:block"
              >
                ESC
              </kbd>
            </div>

            <div
              v-if="!items.length"
              class="px-4 py-14 text-center text-sm text-muted"
            >
              {{ searching ? '搜索中…' : `没有匹配「${q}」的结果` }}
            </div>

            <div v-else id="cmdk-list" ref="listEl" role="listbox" class="max-h-[52vh] overflow-y-auto p-2">
              <div v-for="section in sections" :key="section.group">
                <p class="eyebrow px-3 pb-1.5 pt-3">
                  {{ section.group }}
                </p>
                <button
                  v-for="{ item, index } in section.items"
                  :id="`cmdk-item-${index}`"
                  :key="item.id"
                  type="button"
                  role="option"
                  :aria-selected="active === index"
                  :data-index="index"
                  :class="[
                    'flex w-full items-center gap-3 rounded-[var(--radius-media)] px-3 py-2.5 text-left transition-colors',
                    active === index ? 'bg-subtle text-body' : 'text-muted hover:bg-subtle/60',
                  ]"
                  @click="item.run()"
                  @mouseenter="active = index"
                >
                  <Icon :name="item.icon" class="size-4 shrink-0 text-faint" />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm">{{ item.label }}</span>
                    <span v-if="item.sub" class="mt-0.5 block truncate text-xs text-faint">
                      {{ item.sub }}
                    </span>
                  </span>
                  <Icon
                    v-if="active === index"
                    name="lucide:corner-down-left"
                    class="size-3.5 shrink-0 text-faint"
                  />
                </button>
              </div>
            </div>

            <div
              class="flex items-center gap-5 border-t border-hairline px-5 py-3 font-mono text-xs text-faint"
            >
              <span class="flex items-center gap-1">
                <Icon name="lucide:arrow-up" class="size-3" />
                <Icon name="lucide:arrow-down" class="size-3" />
                选择
              </span>
              <span class="flex items-center gap-1">
                <Icon name="lucide:corner-down-left" class="size-3" />
                打开
              </span>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </ClientOnly>
</template>
