<script setup lang="ts">
/** 面包屑。层级从 useAdminShell 的导航树推导，页面用 useAdminCrumb 追加尾节点 */
const { crumbs } = useAdminShell()
</script>

<template>
  <nav aria-label="面包屑" class="min-w-0">
    <ol class="flex items-center gap-1 text-sm">
      <li v-for="(crumb, i) in crumbs" :key="`${crumb.label}-${i}`" class="flex min-w-0 items-center">
        <span v-if="i > 0" class="mx-2 shrink-0 font-mono text-xs text-faint" aria-hidden="true">/</span>
        <NuxtLink
          v-if="crumb.to"
          :to="crumb.to"
          class="link-line shrink-0 text-muted transition-colors hover:text-body"
        >
          {{ crumb.label }}
        </NuxtLink>
        <!-- 末节点不是链接，且允许被截断（文章标题可能很长） -->
        <span v-else class="truncate font-medium" aria-current="page">{{ crumb.label }}</span>
      </li>
    </ol>
  </nav>
</template>
