<script setup lang="ts">
withDefaults(
  defineProps<{
    title?: string
    description?: string
    icon?: string
  }>(),
  { title: '这里还什么都没有', icon: 'lucide:feather' },
)
</script>

<template>
  <!-- 空状态不画虚线框：一个淡圆相 + 一行宋体，像一页还没落笔的纸 -->
  <div class="flex flex-col items-center py-24 text-center">
    <span
      class="grid size-16 place-items-center rounded-full border border-[var(--line-strong)] text-faint"
      aria-hidden="true"
    >
      <Icon :name="icon" class="size-6" />
    </span>
    <p class="mt-6 font-serif text-2xl">{{ title }}</p>
    <p v-if="description" class="mx-auto mt-3 max-w-sm text-[15px] text-muted">{{ description }}</p>
    <slot />
  </div>
</template>
