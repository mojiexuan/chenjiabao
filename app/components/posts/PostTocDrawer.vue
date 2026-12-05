<script setup lang="ts">
type TocItem = { id: string; text: string; level: number }

/**
 * 移动端目录。xl 以下侧栏放不下，改成右下角悬浮按钮 + 底部抽屉。
 * 长文在手机上没有目录基本没法跳转，这个入口不能省。
 */
const props = defineProps<{ items: TocItem[] }>()

const open = ref(false)

onKeyStroke('Escape', () => (open.value = false))

watch(open, (v) => {
  if (import.meta.client) document.body.style.overflow = v ? 'hidden' : ''
})
onBeforeUnmount(() => {
  if (import.meta.client) document.body.style.overflow = ''
})
</script>

<template>
  <div v-if="props.items.length >= 2" class="xl:hidden">
    <button
      type="button"
      aria-label="打开目录"
      class="fixed bottom-[4.75rem] right-5 z-40 grid size-11 place-items-center rounded-full border border-hairline bg-[color-mix(in_oklab,var(--card)_90%,transparent)] shadow-lg backdrop-blur transition-transform active:scale-95"
      @click="open = true"
    >
      <Icon name="lucide:list" class="size-5" />
    </button>

    <Transition
      enter-from-class="opacity-0"
      enter-active-class="transition-opacity duration-200"
      leave-to-class="opacity-0"
      leave-active-class="transition-opacity duration-150"
    >
      <div
        v-if="open"
        aria-hidden="true"
        class="fixed inset-0 z-40 cursor-close bg-black/45 backdrop-blur-sm"
        @click="open = false"
      />
    </Transition>

    <Transition
      enter-from-class="translate-y-full"
      enter-active-class="transition-transform duration-300 ease-[var(--ease-out-expo)]"
      leave-to-class="translate-y-full"
      leave-active-class="transition-transform duration-200"
    >
      <div
        v-if="open"
        role="dialog"
        aria-modal="true"
        aria-label="文章目录"
        class="fixed inset-x-0 bottom-0 z-50 max-h-[70dvh] overflow-y-auto rounded-t-[var(--radius-panel)] border-t border-hairline bg-card p-5 pb-8"
      >
        <div class="mb-4 flex items-center justify-between">
          <h2 class="font-serif text-lg">目录</h2>
          <button
            type="button"
            aria-label="关闭"
            class="grid size-9 place-items-center rounded-full text-muted transition-colors hover:bg-subtle"
            @click="open = false"
          >
            <Icon name="lucide:x" class="size-5" />
          </button>
        </div>

        <!-- 复用同一个目录组件，点击后自动收起 -->
        <PostsPostToc :items="props.items" drawer @navigate="open = false" />
      </div>
    </Transition>
  </div>
</template>
