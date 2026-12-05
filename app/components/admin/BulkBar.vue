<script setup lang="ts">
defineProps<{
  count: number
  noun: string
}>()

defineEmits<{
  cancel: []
  delete: []
}>()

defineSlots<{
  actions?: () => unknown
}>()
</script>

<template>
  <Transition
    enter-active-class="transition duration-200"
    enter-from-class="opacity-0 translate-y-2"
    leave-active-class="transition duration-150"
    leave-to-class="opacity-0 translate-y-1"
  >
    <div
      v-if="count > 0"
      class="bulk-bar fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-4 rounded-full bg-[var(--bg)] py-2 pl-6 pr-2 text-body"
    >
      <p class="whitespace-nowrap text-sm">
        已选 <span class="font-mono tabular-nums">{{ count }}</span> {{ noun }}
      </p>
      <div class="h-4 w-px bg-[var(--line-strong)] max-sm:hidden" />
      <div class="flex items-center gap-2">
        <slot name="actions" />
        <UiAppButton size="sm" variant="danger" @click="$emit('delete')">
          <Icon name="lucide:trash-2" class="size-3.5" />
          删除
        </UiAppButton>
        <button
          type="button"
          class="h-8 rounded-full px-3 text-xs text-muted transition-colors hover:text-body"
          @click="$emit('cancel')"
        >
          取消
        </button>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
/*
 * 浮条是墨色面。在这里把语义变量就地翻转，
 * 槽里塞进来的 UiAppButton（secondary / ghost）不用知道自己在深底上，也会跟着反相。
 */
.bulk-bar {
  --bg: var(--surface-ink);
  --bg-2: var(--surface-ink-line);
  --fg: var(--surface-ink-fg);
  --fg-2: var(--surface-ink-fg-2);
  --fg-3: var(--surface-ink-fg-3);
  --line-strong: var(--surface-ink-line);
}
</style>
