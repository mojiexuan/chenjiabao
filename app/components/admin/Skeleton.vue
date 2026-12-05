<script setup lang="ts">
/**
 * 骨架占位。后台是 ssr:false，首屏必然有一段等数据的时间 ——
 * 给出结构轮廓比转圈更不容易让人以为页面卡住。
 * 轮廓和真实布局一致：账目式列表、无框统计格、下划线表单。
 */
withDefaults(
  defineProps<{
    /** 行数，列表类页面用 */
    rows?: number
    variant?: 'list' | 'cards' | 'form'
  }>(),
  { rows: 6, variant: 'list' },
)
</script>

<template>
  <div aria-busy="true" aria-live="polite" class="animate-pulse">
    <span class="sr-only">加载中</span>

    <div
      v-if="variant === 'cards'"
      class="-mt-10 grid grid-cols-2 border-b border-[var(--line-strong)] md:-mt-12 lg:grid-cols-4"
    >
      <div
        v-for="i in 4"
        :key="i"
        :class="['space-y-5 py-7', i % 2 === 0 && 'border-l border-hairline pl-5', i === 3 && 'lg:border-l lg:pl-5', i > 1 && 'lg:pl-5']"
      >
        <div class="h-3 w-12 rounded-full bg-subtle" />
        <div class="h-10 w-20 rounded-full bg-subtle" />
      </div>
    </div>

    <div v-else-if="variant === 'form'" class="space-y-7">
      <div v-for="i in rows" :key="i" class="space-y-3">
        <div class="h-3 w-16 rounded-full bg-subtle" />
        <div class="h-px bg-[var(--line-strong)]" />
      </div>
    </div>

    <div v-else class="ledger">
      <div v-for="i in rows" :key="i" class="flex items-center gap-4 py-5">
        <div class="min-w-0 flex-1 space-y-2.5">
          <!-- 宽度轮换，避免整列等宽显得像卡住的表格 -->
          <div :class="['h-3.5 rounded-full bg-subtle', i % 3 === 0 ? 'w-2/5' : 'w-3/5']" />
          <div class="h-2.5 w-1/4 rounded-full bg-subtle" />
        </div>
        <div class="h-3 w-14 shrink-0 rounded-full bg-subtle" />
      </div>
    </div>
  </div>
</template>
