<script setup lang="ts">
type Cat = { slug: string; name: string; color: string; postCount: number }

const props = defineProps<{ categories: Cat[]; activeSlug?: string }>()

const route = useRoute()
const router = useRouter()

const keyword = ref((route.query.q as string) ?? '')

// 输入停顿 400ms 再发请求，避免每敲一个字都查库
const debounced = useDebounceFn((v: string) => {
  const query = { ...route.query }
  if (v) query.q = v
  else delete query.q
  delete query.page
  router.push({ path: route.path, query })
}, 400)

watch(keyword, (v) => {
  if (v === ((route.query.q as string) ?? '')) return
  debounced(v)
})

// 从别处跳回来时同步输入框
watch(
  () => route.query.q,
  (v) => {
    keyword.value = (v as string) ?? ''
  },
)

const items = computed(() => [
  { to: '/posts', label: '全部', color: null, count: null, active: !props.activeSlug },
  ...props.categories.map((c) => ({
    to: `/categories/${c.slug}`,
    label: c.name,
    color: c.color,
    count: c.postCount,
    active: props.activeSlug === c.slug,
  })),
])
</script>

<template>
  <!--
    筛选条：左边分类、右边搜索，同在一条发丝线上。
    选中态用墨色实底（和主按钮同一语言），朱砂留给更重要的地方。
  -->
  <div
    class="mb-14 flex flex-col gap-6 border-b border-hairline pb-6 md:flex-row md:items-center md:justify-between"
  >
    <nav aria-label="按分类筛选" class="-mx-1 flex flex-wrap gap-1.5">
      <NuxtLink
        v-for="it in items"
        :key="it.to"
        :to="it.to"
        :aria-current="it.active ? 'page' : undefined"
        :class="[
          'inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm transition-colors duration-300',
          it.active
            ? 'bg-[var(--fg)] text-[var(--bg)]'
            : 'text-muted hover:bg-subtle hover:text-body',
        ]"
      >
        <span
          v-if="it.color"
          class="size-1.5 rounded-full"
          :style="{ backgroundColor: it.color }"
          aria-hidden="true"
        />
        {{ it.label }}
        <sup v-if="it.count !== null" class="font-mono text-[10px] opacity-60">{{ it.count }}</sup>
      </NuxtLink>
    </nav>

    <!-- 下划线输入框：不画盒子，和眉标、分栏线保持同一种「线」的语言 -->
    <label class="group relative flex w-full items-center md:w-72">
      <Icon
        name="lucide:search"
        class="pointer-events-none absolute left-0 size-4 text-faint transition-colors group-focus-within:text-body"
      />
      <input
        v-model="keyword"
        type="search"
        placeholder="搜索标题或摘要"
        aria-label="搜索文章"
        class="h-10 w-full border-b border-[var(--line-strong)] bg-transparent pl-7 pr-8 text-sm outline-none transition-colors placeholder:text-faint focus:border-[var(--fg)] [&::-webkit-search-cancel-button]:hidden"
      />
      <button
        v-if="keyword"
        type="button"
        aria-label="清空搜索"
        class="absolute right-0 grid size-7 place-items-center rounded-full text-faint transition-colors hover:bg-subtle hover:text-body"
        @click="keyword = ''"
      >
        <Icon name="lucide:x" class="size-3.5" />
      </button>
    </label>
  </div>
</template>
