<script setup lang="ts">
/**
 * 后台外壳。桌面端固定侧栏 + 顶部栏，窄屏侧栏收进抽屉。
 * 侧栏组件在两处复用同一份 DOM，导航项不会两边各写一遍。
 */
const { collapsed, drawerOpen } = useAdminShell()
const route = useRoute()

// 折叠状态存在 localStorage，SSR 拿不到，只能挂载后补
onMounted(() => {
  collapsed.value = localStorage.getItem('admin:collapsed') === '1'
})

// 路由变化关抽屉（点侧栏链接以外的跳转，比如面包屑）
watch(() => route.fullPath, () => (drawerOpen.value = false))
onKeyStroke('Escape', () => (drawerOpen.value = false))

// 抽屉打开时锁滚动，避免背景跟着动
watch(drawerOpen, (open) => {
  if (!import.meta.client) return
  document.body.style.overflow = open ? 'hidden' : ''
})
onBeforeUnmount(() => {
  if (import.meta.client) document.body.style.overflow = ''
})
</script>

<template>
  <div class="flex min-h-dvh bg-page text-body">
    <!-- 桌面端侧栏 -->
    <aside
      :class="[
        'sticky top-0 hidden h-dvh shrink-0 border-r border-hairline transition-[width] duration-300 ease-[var(--ease-out-expo)] lg:block',
        collapsed ? 'w-[60px]' : 'w-56',
      ]"
    >
      <AdminSidebar />
    </aside>

    <!-- 移动端抽屉 -->
    <Transition
      enter-from-class="opacity-0"
      enter-active-class="transition-opacity duration-200"
      leave-to-class="opacity-0"
      leave-active-class="transition-opacity duration-150"
    >
      <div
        v-if="drawerOpen"
        aria-hidden="true"
        class="fixed inset-0 z-40 cursor-close bg-[var(--fg)]/30 backdrop-blur-sm lg:hidden"
        @click="drawerOpen = false"
      />
    </Transition>

    <Transition
      enter-from-class="-translate-x-full"
      enter-active-class="transition-transform duration-300 ease-[var(--ease-out-expo)]"
      leave-to-class="-translate-x-full"
      leave-active-class="transition-transform duration-200"
    >
      <aside
        v-if="drawerOpen"
        class="fixed inset-y-0 left-0 z-50 w-64 border-r border-hairline lg:hidden"
      >
        <AdminSidebar expanded />
      </aside>
    </Transition>

    <!-- 内容区。texture-grain 需要 relative 作定位基准 -->
    <div class="flex min-w-0 flex-1 flex-col">
      <AdminTopbar />
      <main class="relative flex-1">
        <div class="relative mx-auto max-w-6xl px-5 py-10 md:px-10 md:py-14">
          <slot />
        </div>
      </main>
    </div>
  </div>
</template>
