<script setup lang="ts">
/**
 * 后台顶部栏：抽屉开关 + 面包屑 + 快捷动作 + 待办 + 用户菜单。
 * sticky 在滚动时保留，长列表页面不用回到顶部才能导航。
 */
const { drawerOpen, pendingTotal } = useAdminShell()
const { show: openPalette } = useCommandPalette()
</script>

<template>
  <header
    class="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2.5 border-b border-hairline bg-[var(--bg)]/85 px-5 backdrop-blur-md md:px-10"
  >
    <!-- 移动端抽屉开关 -->
    <button
      type="button"
      aria-label="打开导航"
      class="grid size-9 shrink-0 place-items-center rounded-full border border-hairline text-muted transition-colors hover:border-[var(--line-strong)] hover:text-body lg:hidden"
      @click="drawerOpen = true"
    >
      <Icon name="lucide:menu" class="size-4" />
    </button>

    <AdminBreadcrumb class="flex-1" />

    <!-- 搜索：复用前台命令面板，后台页面也在索引里 -->
    <button
      type="button"
      class="hidden h-9 items-center gap-2 rounded-full border border-hairline pl-3.5 pr-2 text-sm text-muted transition-colors hover:border-[var(--line-strong)] hover:text-body sm:flex"
      @click="openPalette()"
    >
      <Icon name="lucide:search" class="size-4" />
      <span>搜索</span>
      <kbd class="rounded-full bg-subtle px-2 py-0.5 font-mono text-[10px]">
        ⌘K
      </kbd>
    </button>

    <UiAppButton to="/admin/posts/new" size="sm" class="max-sm:hidden">
      <Icon name="lucide:pen-line" class="size-3.5" />
      写文章
    </UiAppButton>
    <!-- 窄屏只留图标，标题栏不至于挤成一团 -->
    <NuxtLink
      to="/admin/posts/new"
      aria-label="写文章"
      class="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--fg)] text-[var(--bg)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--on-accent)] sm:hidden"
    >
      <Icon name="lucide:pen-line" class="size-4" />
    </NuxtLink>

    <NuxtLink
      to="/admin/comments?status=pending"
      :aria-label="pendingTotal > 0 ? `${pendingTotal} 项待处理` : '暂无待处理'"
      class="relative grid size-9 shrink-0 place-items-center rounded-full border border-hairline text-muted transition-colors hover:border-[var(--line-strong)] hover:text-body"
    >
      <Icon name="lucide:bell" class="size-4" />
      <span
        v-if="pendingTotal > 0"
        class="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[10px] tabular-nums text-on-accent"
      >
        {{ pendingTotal > 99 ? '99+' : pendingTotal }}
      </span>
    </NuxtLink>

    <LayoutUserMenu />
  </header>
</template>
