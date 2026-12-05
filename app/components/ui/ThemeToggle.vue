<script setup lang="ts">
const { isDark, toggle } = useTheme()
const mounted = ref(false)
onMounted(() => (mounted.value = true))
</script>

<template>
  <button
    type="button"
    :aria-label="isDark ? '切换到浅色模式' : '切换到深色模式'"
    class="relative grid size-9 place-items-center rounded-full border border-hairline transition-colors hover:border-[var(--line-strong)] hover:bg-subtle"
    @click="toggle"
  >
    <span v-if="mounted" class="relative block size-[18px]">
      <Icon
        name="lucide:sun"
        class="absolute inset-0 size-[18px] transition-all duration-300"
        :style="{ opacity: isDark ? 0 : 1, transform: isDark ? 'rotate(90deg) scale(0.5)' : 'none' }"
      />
      <Icon
        name="lucide:moon"
        class="absolute inset-0 size-[18px] transition-all duration-300"
        :style="{ opacity: isDark ? 1 : 0, transform: isDark ? 'none' : 'rotate(-90deg) scale(0.5)' }"
      />
    </span>
  </button>
</template>
