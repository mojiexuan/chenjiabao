<script setup lang="ts">
const route = useRoute()

// 路由切换后刷新 ScrollTrigger，否则新页面沿用旧高度算错触发点
watch(
  () => route.fullPath,
  async () => {
    if (!import.meta.client) return
    await nextTick()
    ensureGsap()
    requestAnimationFrame(() => ScrollTrigger.refresh())
  },
)
</script>

<template>
  <div class="min-h-dvh bg-page text-body">
    <a
      href="#main"
      class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-on-accent"
    >
      跳到主内容
    </a>
    <LayoutSiteHeader />
    <main id="main">
      <slot />
    </main>
    <LayoutSiteFooter />
  </div>
</template>
