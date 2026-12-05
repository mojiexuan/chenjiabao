<script setup lang="ts">
const settings = useSettings()
const siteName = computed(() => settings.value.siteName)
const { show: showPalette } = useCommandPalette()

/**
 * 上下文条：文章页滚过「返回文章列表」后，这里换成返回按钮 + 文章标题。
 * 内容由页面通过 useHeaderContextOn 提供，页头不判断路由。
 */
const { context, active } = useHeaderContext()
const showContext = computed(() => active.value && Boolean(context.value))

// Mac 显示 ⌘K，其他平台 Ctrl K。SSR 阶段拿不到 navigator，先按 Ctrl 渲染再在客户端纠正。
const isMac = ref(false)
onMounted(() => {
  isMac.value = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
})
const shortcutHint = computed(() => (isMac.value ? '⌘K' : 'Ctrl K'))

/*
 * 页头在页面顶端时完全透明、没有底线，和首屏融为一体；
 * 滚动后才浮出纸色底和发丝线。避免「一条横杠永远压在内容上」的模板感。
 */
const { y } = useWindowScroll()
const scrolled = computed(() => y.value > 8)
</script>

<template>
  <header
    :class="[
      'sticky top-0 z-40 border-b transition-[background-color,border-color] duration-500',
      scrolled
        ? 'border-hairline bg-[color-mix(in_oklab,var(--bg)_82%,transparent)] backdrop-blur-xl backdrop-saturate-150'
        : 'border-transparent bg-transparent',
    ]"
  >
    <!-- 高度走 --header-h：上下文条和目录定位都按它算偏移 -->
    <div
      class="container-page flex h-[var(--header-h)] items-center justify-between gap-6"
    >
      <!--
        品牌区和上下文条上下滑动切换。
        两者都 absolute 叠在同一个格子里，靠 translate-y 一进一出；
        外层 relative + overflow-hidden 把越界部分裁掉做出「滚动」的观感。
        高度写死 40px：里面是单行文字，不需要随内容变。
      -->
      <!--
        用 grid 把两者叠在同一个格子里（都放 grid-area 1/1），而不是 absolute。
        absolute 会让两个子元素都脱离文档流，外层就塌成零宽 —— 品牌区直接消失（踩过）。
        grid 叠放的子元素仍在流内，容器会按较宽的那个撑开，overflow-hidden 照样能裁切滑动。
      -->
      <div class="grid h-10 min-w-0 flex-1 grid-cols-1 overflow-hidden md:flex-none">
        <Transition
          enter-from-class="translate-y-full opacity-0"
          enter-active-class="motion-safe:transition motion-safe:duration-[420ms] motion-safe:ease-[var(--ease-out-expo)]"
          leave-to-class="-translate-y-full opacity-0"
          leave-active-class="motion-safe:transition motion-safe:duration-[420ms] motion-safe:ease-[var(--ease-out-expo)]"
        >
          <NuxtLink
            v-if="!showContext"
            to="/"
            class="group flex min-w-0 items-center gap-2.5 text-[17px] tracking-tight [grid-area:1/1]"
            aria-label="回到首页"
          >
            <SharedBrandMark />
            <span class="truncate font-serif text-[18px] font-medium tracking-[0.06em]">{{ siteName }}</span>
          </NuxtLink>

          <div v-else class="flex min-w-0 items-center gap-2.5 [grid-area:1/1]">
            <NuxtLink
              v-if="context?.backTo"
              :to="context.backTo"
              :aria-label="context.backLabel ?? '返回'"
              :title="context.backLabel ?? '返回'"
              class="group grid size-9 shrink-0 place-items-center rounded-full border border-hairline text-muted transition-colors hover:border-[var(--line-strong)] hover:text-accent"
            >
              <Icon
                name="lucide:arrow-left"
                class="size-4 transition-transform duration-300 group-hover:-translate-x-0.5"
              />
            </NuxtLink>
            <!-- 标题可能很长，限一下最大宽度免得把右侧按钮挤出去 -->
            <p
              class="truncate font-serif text-[15px] md:max-w-[22rem] lg:max-w-[30rem]"
              :title="context?.title"
            >
              {{ context?.title }}
            </p>
          </div>
        </Transition>
      </div>

      <!-- 上下文态下隐藏主导航，把宽度让给标题 -->
      <nav v-show="!showContext" aria-label="主导航" class="hidden lg:block">
        <LayoutNavLinks />
      </nav>

      <div class="flex items-center gap-2">
        <button
          type="button"
          :aria-label="`搜索（${shortcutHint}）`"
          class="inline-flex h-9 items-center gap-2 rounded-full border border-hairline pl-3.5 pr-2 text-sm text-muted transition-colors hover:border-[var(--line-strong)] hover:text-body max-sm:w-9 max-sm:justify-center max-sm:p-0"
          @click="showPalette()"
        >
          <Icon name="lucide:search" class="size-4" />
          <span class="max-lg:hidden">搜索</span>
          <kbd class="rounded-full bg-subtle px-2 py-0.5 font-mono text-[10px] max-sm:hidden">
            {{ shortcutHint }}
          </kbd>
        </button>
        <UiThemeToggle />
        <LayoutUserMenu />
        <LayoutMobileNav />
      </div>
    </div>
  </header>
</template>
