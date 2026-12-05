<script setup lang="ts">
import { ADMIN_NAV } from '#shared/utils/admin-nav'

/**
 * 页面标题区。和前台 PageHeader 同一套语言：眉标 + 衬线标题 + 一条强线收尾，
 * 字号收一档 —— 后台是工具，标题要醒目但不能抢走下面的内容。
 * 眉标默认取当前页所属的导航分组（「内容」「社区」…），不用每页手写。
 */
const props = defineProps<{ title: string; description?: string; eyebrow?: string }>()

const route = useRoute()

const groupLabel = computed(() => {
  if (props.eyebrow) return props.eyebrow
  const path = route.path.replace(/\/+$/, '') || '/admin'
  const match = (to: string) => (to === '/admin' ? path === '/admin' : path === to || path.startsWith(`${to}/`))
  return ADMIN_NAV.find((g) => g.items.some((i) => match(i.to)))?.label ?? '后台'
})
</script>

<template>
  <div
    class="mb-10 flex flex-wrap items-end justify-between gap-x-6 gap-y-5 border-b border-[var(--line-strong)] pb-6 md:mb-12"
  >
    <div class="min-w-0">
      <p class="eyebrow flex items-center gap-3">
        <span class="size-1.5 rounded-full bg-accent" aria-hidden="true" />
        {{ groupLabel }}
      </p>
      <h1 class="mt-4 font-serif text-[clamp(1.875rem,3vw,2.5rem)] leading-tight">{{ title }}</h1>
      <p v-if="description" class="mt-3 max-w-xl text-sm leading-relaxed text-muted">
        {{ description }}
      </p>
    </div>
    <div class="flex shrink-0 flex-wrap items-center gap-2">
      <slot name="action" />
    </div>
  </div>
</template>
