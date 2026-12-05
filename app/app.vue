<script setup lang="ts">
const settings = useSettings()

useHead({
  titleTemplate: (title) => {
    const name = settings.value.siteName
    return title ? `${title} · ${name}` : `${name} · 个人站点`
  },
})
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <NuxtLoadingIndicator color="var(--accent)" :height="2" />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <SharedCommandPalette />
    <!-- 组件名带目录前缀（components/ui/ToastHost.vue → UiToastHost）。
         之前写成 <ToastHost /> 解析不到，全站 toast 提示都是静默的。 -->
    <UiToastHost />
  </div>
</template>
