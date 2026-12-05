<script setup lang="ts">
import type { TrendPoint } from '~~/server/utils/admin-queries'

const props = withDefaults(
  defineProps<{
    data: TrendPoint[]
    height?: number
    color?: string
  }>(),
  { height: 32, color: 'var(--accent)' },
)

/**
 * viewBox 固定 100 宽，靠 preserveAspectRatio="none" 横向拉满容器。
 * 描边用 non-scaling-stroke，否则横向拉伸会把线压成粗细不均。
 * 上下留 2 的内边距，不然峰值点的描边会被 viewBox 裁掉一半。
 */
const geom = computed(() => {
  if (!props.data.length) return null

  const pad = 2
  const h = props.height
  const w = 100
  const max = Math.max(...props.data.map((d) => Number(d.value)), 1)
  const step = w / Math.max(props.data.length - 1, 1)

  const pts = props.data.map((d, i) => {
    const x = i * step
    const y = pad + (1 - Number(d.value) / max) * (h - pad * 2)
    return `${x.toFixed(2)},${y.toFixed(2)}`
  })

  return {
    viewBox: `0 0 ${w} ${h}`,
    line: pts.join(' '),
    area: `0,${h} ${pts.join(' ')} ${w},${h}`,
  }
})
</script>

<template>
  <svg
    v-if="geom"
    :viewBox="geom.viewBox"
    :style="{ height: `${height}px` }"
    class="w-full"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <polygon :points="geom.area" :fill="color" opacity="0.1" />
    <polyline
      :points="geom.line"
      fill="none"
      :stroke="color"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
    />
  </svg>
</template>
