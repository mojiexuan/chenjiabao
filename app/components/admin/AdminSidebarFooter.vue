<script setup lang="ts">
/** 侧栏底部：主题切换 + 折叠开关。折叠态改成上下排列 */
defineProps<{ showLabel?: boolean }>()

const { collapsed, toggleCollapsed } = useAdminShell()
</script>

<template>
  <div
    :class="[
      'flex shrink-0 items-center border-t border-hairline p-2',
      showLabel ? 'gap-1' : 'flex-col gap-1',
    ]"
  >
    <UiThemeToggle />

    <!-- 折叠开关只在桌面端有意义，抽屉里不显示 -->
    <button
      type="button"
      :title="collapsed ? '展开侧栏' : '收起侧栏'"
      :aria-label="collapsed ? '展开侧栏' : '收起侧栏'"
      :class="[
        'hidden size-9 place-items-center rounded-full border border-hairline text-faint transition-colors hover:border-[var(--line-strong)] hover:text-body lg:grid',
        // 只有横排（展开态）才把开关推到右边；折叠态是纵向排列，
        // 这里的 auto 外边距会把它顶到右边缘，和上面的主题按钮错开
        showLabel && 'ml-auto',
      ]"
      @click="toggleCollapsed"
    >
      <Icon
        :name="collapsed ? 'lucide:panel-left-open' : 'lucide:panel-left-close'"
        class="size-[17px]"
      />
    </button>
  </div>
</template>
