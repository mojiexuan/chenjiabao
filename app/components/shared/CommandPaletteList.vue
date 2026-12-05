<script setup lang="ts">
import type { CommandItem, CommandSection } from './command-palette.types'

const props = defineProps<{
  sections: CommandSection[]
  active: number
  searching: boolean
  term: string
}>()

const emit = defineEmits<{ 'update:active': [number]; run: [CommandItem] }>()

const listEl = ref<HTMLElement | null>(null)

watch(
  () => props.active,
  () => {
    nextTick(() => {
      listEl.value
        ?.querySelector<HTMLElement>(`[data-index="${props.active}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    })
  },
)

function scrollTo(index: number) {
  nextTick(() => {
    listEl.value
      ?.querySelector<HTMLElement>(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  })
}

defineExpose({ scrollTo })
</script>

<template>
  <div v-if="!sections.length" class="px-4 py-14 text-center text-sm text-muted">
    {{ searching ? '搜索中…' : `没有匹配「${term}」的结果` }}
  </div>

  <div v-else id="cmdk-list" ref="listEl" role="listbox" class="max-h-[52vh] overflow-y-auto p-2">
    <div v-for="section in sections" :key="section.group">
      <p class="eyebrow px-3 pb-1.5 pt-3">{{ section.group }}</p>
      <button
        v-for="{ item, index } in section.items"
        :id="`cmdk-item-${index}`"
        :key="item.id"
        type="button"
        role="option"
        :aria-selected="active === index"
        :data-index="index"
        :class="[
          'flex w-full items-center gap-3 rounded-[var(--radius-media)] px-3 py-2.5 text-left transition-colors',
          active === index ? 'bg-subtle text-body' : 'text-muted hover:bg-subtle/60',
        ]"
        @click="emit('run', item)"
        @mouseenter="emit('update:active', index)"
      >
        <Icon :name="item.icon" class="size-4 shrink-0 text-faint" />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm">{{ item.label }}</span>
          <span v-if="item.sub" class="mt-0.5 block truncate text-xs text-faint">
            {{ item.sub }}
          </span>
        </span>
        <Icon
          v-if="active === index"
          name="lucide:corner-down-left"
          class="size-3.5 shrink-0 text-faint"
        />
      </button>
    </div>
  </div>

  <div
    class="flex items-center gap-5 border-t border-hairline px-5 py-3 font-mono text-xs text-faint"
  >
    <span class="flex items-center gap-1">
      <Icon name="lucide:arrow-up" class="size-3" />
      <Icon name="lucide:arrow-down" class="size-3" />
      选择
    </span>
    <span class="flex items-center gap-1">
      <Icon name="lucide:corner-down-left" class="size-3" />
      打开
    </span>
  </div>
</template>
