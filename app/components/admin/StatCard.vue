<script setup lang="ts">
import type { TrendPoint } from '~~/server/utils/admin-queries'

/**
 * 仪表盘的一格。没有卡片框：格与格之间的竖线由父级栅格画，
 * 这里只负责「眉标 → 大号衬线数字 → 走势线 → 注脚」这条阅读顺序。
 */
defineProps<{
  label: string
  value: number | string
  trend?: TrendPoint[]
  trendLabel?: string
  to?: string
}>()
</script>

<template>
  <component :is="to ? 'NuxtLink' : 'div'" :to="to" class="group relative flex flex-col py-7">
    <div class="flex items-start justify-between gap-3">
      <p class="eyebrow">{{ label }}</p>
      <Icon
        v-if="to"
        name="lucide:arrow-up-right"
        class="size-4 text-faint transition-[color,transform] duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-45 group-hover:text-accent"
        aria-hidden="true"
      />
    </div>

    <p class="mt-5 font-serif text-[2.75rem] leading-none tabular-nums">
      {{ typeof value === 'number' ? value.toLocaleString('zh-CN') : value }}
    </p>

    <div v-if="trend && trend.length" class="mt-5">
      <AdminSparkline :data="trend" :height="28" />
      <p v-if="trendLabel" class="mt-2 font-mono text-xs text-faint">{{ trendLabel }}</p>
    </div>

    <slot />
  </component>
</template>
