<script setup lang="ts">
const settings = useSettings()
const open = ref(false)
const panel = ref<HTMLElement | null>(null)

// 抽屉打开时锁滚动
watch(open, (v) => {
  if (!import.meta.client) return
  document.body.style.overflow = v ? 'hidden' : ''
})
onBeforeUnmount(() => {
  if (import.meta.client) document.body.style.overflow = ''
})

onKeyStroke('Escape', () => (open.value = false))

// 关闭时也要解锁，路由跳转同理
const route = useRoute()
watch(() => route.path, () => (open.value = false))

watch(open, async (v) => {
  if (!v) return
  await nextTick()
  const el = panel.value
  if (!el || prefersReducedMotion()) return
  ensureGsap()
  gsap.from(el.querySelectorAll('li'), {
    y: 28,
    opacity: 0,
    duration: 0.7,
    stagger: 0.06,
    ease: 'expo.out',
  })
})
</script>

<template>
  <div class="md:hidden">
    <button
      type="button"
      aria-label="打开菜单"
      :aria-expanded="open"
      class="grid size-9 place-items-center rounded-full border border-hairline transition-colors hover:border-[var(--line-strong)]"
      @click="open = true"
    >
      <Icon name="lucide:menu" class="size-[18px]" />
    </button>

    <Teleport to="body">
      <Transition
        enter-from-class="opacity-0"
        enter-active-class="motion-safe:transition-opacity motion-safe:duration-300"
        leave-to-class="opacity-0"
        leave-active-class="motion-safe:transition-opacity motion-safe:duration-200"
      >
        <!--
          全屏纸面而不是侧边抽屉：移动端的导航就是一页目录，
          大字号编号列表比窄抽屉里的小字更好点、也更有版面感。
        -->
        <div
          v-if="open"
          ref="panel"
          role="dialog"
          aria-modal="true"
          aria-label="站点菜单"
          class="fixed inset-0 z-50 flex flex-col bg-page px-5 pb-8 md:hidden"
        >
          <div class="flex h-[var(--header-h)] items-center justify-between">
            <span class="eyebrow">目录 / Index</span>
            <button
              type="button"
              aria-label="关闭菜单"
              class="grid size-9 place-items-center rounded-full border border-hairline"
              @click="open = false"
            >
              <Icon name="lucide:x" class="size-[18px]" />
            </button>
          </div>
          <div class="mt-8 flex-1">
            <LayoutNavLinks mobile @navigate="open = false" />
          </div>
          <p class="font-hand text-2xl text-accent">{{ settings.siteName }}</p>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
