<script setup lang="ts">
/**
 * 后台分页。和前台 AppPagination 同一个样子（圆形等宽页码、当前页墨底），
 * 区别只是这里发事件而不是改 URL —— 后台列表的筛选状态都在页面本地。
 */
const props = defineProps<{
  total: number
  page: number
  limit: number
  /** 省略号前后各留几页 */
  siblings?: number
}>()

const emit = defineEmits<{ goto: [page: number] }>()

const totalPages = computed(() => Math.max(1, Math.ceil(props.total / props.limit)))

const pages = computed(() => {
  const s = props.siblings ?? 1
  const n = totalPages.value
  if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1)

  const left = Math.max(2, props.page - s)
  const right = Math.min(n - 1, props.page + s)
  const range: (number | string)[] = [1]
  if (left > 2) range.push('...')
  for (let i = left; i <= right; i++) range.push(i)
  if (right < n - 1) range.push('...')
  range.push(n)
  return range
})

function go(p: number | string) {
  if (typeof p === 'string') return
  emit('goto', p)
}

const edge =
  'inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-muted transition-colors hover:text-body disabled:pointer-events-none disabled:opacity-30'
</script>

<template>
  <nav
    v-if="total > limit"
    class="mt-10 flex items-center justify-between gap-4 border-t border-hairline pt-5"
    aria-label="分页导航"
  >
    <button type="button" :disabled="page <= 1" :class="edge" @click="emit('goto', page - 1)">
      <Icon name="lucide:arrow-left" class="size-4" />
      <span class="max-sm:sr-only">上一页</span>
    </button>

    <div class="flex items-center gap-1">
      <button
        v-for="(p, i) in pages"
        :key="i"
        type="button"
        :disabled="typeof p === 'string'"
        :aria-label="typeof p === 'number' ? `第 ${p} 页` : undefined"
        :aria-current="p === page ? 'page' : undefined"
        :class="[
          'grid size-9 place-items-center rounded-full font-mono text-xs tabular-nums transition-colors',
          p === page ? 'bg-[var(--fg)] text-[var(--bg)]' : 'text-muted hover:bg-subtle hover:text-body',
          typeof p === 'string' && 'pointer-events-none',
        ]"
        @click="go(p)"
      >
        {{ typeof p === 'number' ? pad2(p) : '…' }}
      </button>
    </div>

    <button
      type="button"
      :disabled="page >= totalPages"
      :class="edge"
      @click="emit('goto', page + 1)"
    >
      <span class="max-sm:sr-only">下一页</span>
      <Icon name="lucide:arrow-right" class="size-4" />
    </button>
  </nav>
</template>
