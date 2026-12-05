<script setup lang="ts">
import { ADMIN_NAV_VISIBLE } from '#shared/utils/admin-nav'

/**
 * 后台侧栏。桌面端可折叠成图标条，移动端由 AdminShell 包在抽屉里复用同一份 DOM。
 */
const props = defineProps<{
  /** 抽屉模式下强制展开文字，忽略折叠状态 */
  expanded?: boolean
}>()

const { collapsed, isActive, badgeCount, drawerOpen } = useAdminShell()
const settings = useSettings()

/** 折叠时只显示图标；抽屉里永远是展开态 */
const showLabel = computed(() => props.expanded || !collapsed.value)

function onNavigate() {
  // 移动端点完就收起抽屉，否则挡住内容
  drawerOpen.value = false
}
</script>

<template>
  <div class="flex h-full flex-col bg-page">
    <!-- 品牌区：回前台的入口 -->
    <div
      :class="[
        'flex h-16 shrink-0 items-center border-b border-hairline',
        showLabel ? 'gap-2.5 px-4' : 'justify-center px-2',
      ]"
    >
      <NuxtLink to="/" title="回到前台" class="flex min-w-0 items-center gap-2.5">
        <SharedBrandMark size="size-7" rounded="rounded-lg" text-class="text-xs" />
        <span v-if="showLabel" class="truncate font-serif text-[15px] font-medium tracking-[0.06em]">
          {{ settings.siteName }}
        </span>
      </NuxtLink>
    </div>

    <nav :aria-label="'后台导航'" class="flex-1 overflow-y-auto overscroll-contain py-5">
      <div v-for="(group, gi) in ADMIN_NAV_VISIBLE" :key="group.label" :class="gi > 0 && 'mt-6'">
        <p
          v-if="showLabel"
          class="eyebrow mb-2 px-5"
        >
          {{ group.label }}
        </p>
        <!-- 折叠态放不下标题，用一条短线代替分组边界 -->
        <div v-else-if="gi > 0" class="mx-auto mb-2.5 h-px w-5 bg-hairline" />

        <ul class="space-y-0.5 px-2.5">
          <li v-for="item in group.items" :key="item.to">
            <NuxtLink
              :to="item.to"
              :title="showLabel ? undefined : item.label"
              :aria-current="isActive(item.to) ? 'page' : undefined"
              :class="[
                'group relative flex items-center rounded-full text-sm transition-colors duration-300',
                showLabel ? 'gap-2.5 py-2 pl-3 pr-2.5' : 'justify-center py-2.5',
                isActive(item.to)
                  ? 'bg-subtle font-medium text-body'
                  : 'text-muted hover:text-body',
              ]"
              @click="onNavigate"
            >
              <!-- 当前项：和前台目录同一个记号 —— 一粒朱砂点，不整块染色 -->
              <span
                v-if="isActive(item.to)"
                :class="[
                  'absolute size-1.5 rounded-full bg-accent',
                  showLabel ? 'right-3 top-1/2 -translate-y-1/2' : 'bottom-1 left-1/2 -translate-x-1/2',
                ]"
                aria-hidden="true"
              />
              <Icon :name="item.icon" class="size-[17px] shrink-0" />
              <span v-if="showLabel" class="truncate">{{ item.label }}</span>

              <span
                v-if="badgeCount(item.badge) > 0 && showLabel"
                :class="[
                  'ml-auto font-mono text-xs tabular-nums text-accent',
                  isActive(item.to) && 'mr-3',
                ]"
              >
                {{ badgeCount(item.badge) }}
              </span>
              <!-- 折叠态放不下数字，用一个点表示有待处理 -->
              <span
                v-else-if="badgeCount(item.badge) > 0"
                class="absolute right-2 top-2 size-1.5 rounded-full bg-accent"
              />
            </NuxtLink>
          </li>
        </ul>
      </div>
    </nav>

    <AdminSidebarFooter :show-label="showLabel" />
  </div>
</template>
