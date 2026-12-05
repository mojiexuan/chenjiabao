<script setup lang="ts">
const props = defineProps<{
  page: number
  totalPages: number
  basePath: string
  query?: Record<string, string | undefined>
}>()

function hrefFor(p: number) {
  const q: Record<string, string> = {}
  for (const [k, v] of Object.entries(props.query ?? {})) {
    if (v && k !== 'page') q[k] = v
  }
  if (p > 1) q.page = String(p)
  return { path: props.basePath, query: q }
}

/** 生成 1 … 4 5 6 … 20 这样的页码序列 */
const pages = computed<(number | '…')[]>(() => {
  const { page, totalPages: total } = props
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)

  const out: (number | '…')[] = [1]
  const start = Math.max(2, page - 1)
  const end = Math.min(total - 1, page + 1)
  if (start > 2) out.push('…')
  for (let i = start; i <= end; i++) out.push(i)
  if (end < total - 1) out.push('…')
  out.push(total)
  return out
})

const step =
  'group inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm transition-colors hover:bg-subtle'
</script>

<template>
  <!--
    分页：上一页 / 页码 / 下一页 三段，压在一条线上。
    页码用等宽数字，当前页墨色实心圆 —— 和筛选条的选中态是同一种语言。
  -->
  <nav
    v-if="totalPages > 1"
    aria-label="分页"
    class="mt-20 grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-t border-hairline pt-6"
  >
    <div>
      <NuxtLink v-if="page > 1" :to="hrefFor(page - 1)" :class="step" rel="prev">
        <Icon
          name="lucide:arrow-left"
          class="size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-x-1"
        />
        <span class="max-sm:sr-only">上一页</span>
      </NuxtLink>
    </div>

    <ol class="flex items-center gap-1">
      <li v-for="(p, i) in pages" :key="`${p}-${i}`">
        <span v-if="p === '…'" class="px-1.5 font-mono text-xs text-faint">…</span>
        <NuxtLink
          v-else
          :to="hrefFor(p)"
          :aria-current="p === page ? 'page' : undefined"
          :class="[
            'grid size-10 place-items-center rounded-full font-mono text-[13px] tabular-nums transition-colors',
            p === page ? 'bg-[var(--fg)] text-[var(--bg)]' : 'text-muted hover:bg-subtle hover:text-body',
          ]"
        >
          {{ pad2(p) }}
        </NuxtLink>
      </li>
    </ol>

    <div class="flex justify-end">
      <NuxtLink v-if="page < totalPages" :to="hrefFor(page + 1)" :class="step" rel="next">
        <span class="max-sm:sr-only">下一页</span>
        <Icon
          name="lucide:arrow-right"
          class="size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
        />
      </NuxtLink>
    </div>
  </nav>
</template>
