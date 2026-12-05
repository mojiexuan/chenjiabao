<script setup lang="ts">
/**
 * 用户头像。没有图或加载失败时回落到首字方块。
 * 底色按名字取模，同一个用户每次渲染颜色稳定 —— 比随机色更像身份标识。
 */
const props = withDefaults(
  defineProps<{
    name: string
    src?: string | null
    size?: string
    rounded?: string
    textClass?: string
  }>(),
  { size: 'size-9', rounded: 'rounded-lg', textClass: 'text-xs' },
)

const failed = ref(false)

// 暖调色板，和站点色系同源，都够深以承白字
const PALETTE = ['#D97757', '#C2703F', '#B08356', '#9E6B52', '#C4825E', '#8F7A56']

const bg = computed(() => {
  let h = 0
  for (const ch of props.name) h = (h + (ch.codePointAt(0) ?? 0)) % 9973
  return PALETTE[h % PALETTE.length]
})

const initial = computed(() => props.name.trim().slice(0, 1).toUpperCase() || '?')

// 换头像后要给新图一次机会，否则一直显示回落态
watch(() => props.src, () => (failed.value = false))
</script>

<template>
  <span :class="['relative block shrink-0 overflow-hidden font-medium', size, rounded]">
    <img
      v-if="src && !failed"
      :src="src"
      :alt="name"
      class="absolute inset-0 size-full object-cover"
      @error="failed = true"
    />
    <span
      v-else
      :class="['grid size-full place-items-center text-white', textClass]"
      :style="{ backgroundColor: bg }"
    >
      {{ initial }}
    </span>
  </span>
</template>
