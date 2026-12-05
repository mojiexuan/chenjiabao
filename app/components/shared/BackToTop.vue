<script setup lang="ts">
/** 回到顶部。滚过一屏才出现，长文才需要它 */
const { y } = useWindowScroll()
const visible = computed(() => y.value > 800)

function toTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
</script>

<template>
  <Transition
    enter-from-class="opacity-0 translate-y-2"
    enter-active-class="transition duration-300"
    leave-to-class="opacity-0 translate-y-2"
    leave-active-class="transition duration-200"
  >
    <button
      v-if="visible"
      type="button"
      aria-label="回到顶部"
      title="回到顶部"
      class="fixed bottom-6 right-5 z-30 grid size-11 place-items-center rounded-full border border-hairline bg-[color-mix(in_oklab,var(--card)_90%,transparent)] text-muted shadow-lg backdrop-blur transition-colors hover:text-accent xl:bottom-8"
      @click="toTop"
    >
      <Icon name="lucide:arrow-up" class="size-4" />
    </button>
  </Transition>
</template>
