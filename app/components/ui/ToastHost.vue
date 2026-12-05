<script setup lang="ts">
const { toasts, dismiss } = useToast()

/*
 * 墨色胶囊 + 状态圆点。和后台 .status 一样，颜色只给点，含义由文字承载。
 * 暗色模式下 surface-ink 比页面更深，仍然读得出是浮在上面的一层。
 */
const DOTS = {
  success: 'bg-[var(--ok)]',
  error: 'bg-[var(--danger)]',
  info: 'bg-[var(--accent-bright)]',
} as const
</script>

<template>
  <div
    class="pointer-events-none fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5"
    role="status"
    aria-live="polite"
  >
    <TransitionGroup
      enter-from-class="translate-y-3 opacity-0"
      enter-active-class="transition duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
      leave-to-class="translate-x-4 opacity-0"
      leave-active-class="transition duration-200"
    >
      <div
        v-for="t in toasts"
        :key="t.id"
        class="pointer-events-auto flex max-w-sm items-center gap-3 rounded-[var(--radius-panel)] bg-[var(--surface-ink)] py-2.5 pl-4 pr-2 text-sm text-[var(--surface-ink-fg)]"
      >
        <span :class="['size-1.5 shrink-0 rounded-full', DOTS[t.type]]" aria-hidden="true" />
        <span class="flex-1 leading-relaxed">{{ t.message }}</span>
        <button
          type="button"
          aria-label="关闭提示"
          class="grid size-7 shrink-0 place-items-center rounded-full text-[var(--surface-ink-fg-3)] transition-colors hover:text-[var(--surface-ink-fg)]"
          @click="dismiss(t.id)"
        >
          <Icon name="lucide:x" class="size-3.5" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
