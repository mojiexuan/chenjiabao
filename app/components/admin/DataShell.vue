<script setup lang="ts">
/**
 * 列表页的加载/出错/空态三态外壳。
 *
 * 每个后台列表页都要处理这三种情况，之前是各写一遍 v-if ——
 * 收成一个组件后，行为一致，加新页面也不会漏掉出错态。
 */
withDefaults(
  defineProps<{
    pending?: boolean
    error?: unknown
    /** 数据是否为空。由调用方判断，因为「空」的定义各页不同 */
    empty?: boolean
    emptyIcon?: string
    emptyText?: string
    skeletonRows?: number
    skeletonVariant?: 'list' | 'cards' | 'form'
  }>(),
  {
    emptyIcon: 'lucide:inbox',
    emptyText: '还没有数据',
    skeletonRows: 6,
    skeletonVariant: 'list',
  },
)

const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <!-- 首屏加载：有数据时不显示骨架，避免刷新列表时整页闪一下 -->
  <AdminSkeleton v-if="pending && empty" :rows="skeletonRows" :variant="skeletonVariant" />

  <div v-else-if="error" role="alert" class="ledger-empty">
    <span class="mx-auto grid size-12 place-items-center rounded-full border border-[var(--danger)] text-[var(--danger)]">
      <Icon name="lucide:cloud-off" class="size-5" />
    </span>
    <p class="mt-4">{{ extractError(error, '加载失败') }}</p>
    <UiAppButton size="sm" variant="secondary" class="mt-5" @click="emit('retry')">
      <Icon name="lucide:refresh-cw" class="size-3.5" />
      重试
    </UiAppButton>
  </div>

  <div v-else-if="empty" class="ledger-empty">
    <span class="mx-auto grid size-12 place-items-center rounded-full border border-[var(--line-strong)] text-faint">
      <Icon :name="emptyIcon" class="size-5" />
    </span>
    <p class="mt-4">{{ emptyText }}</p>
    <slot name="empty-action" />
  </div>

  <slot v-else />
</template>
