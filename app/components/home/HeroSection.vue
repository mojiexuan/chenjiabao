<script setup lang="ts">
defineProps<{
  tagline: string
  /** 主视觉右上角的短句，不填不显示 */
  motto?: string
  /** 大标题下方的引言，不填不显示 */
  intro?: string
  /** 署名，以毛笔字落款。不填就不显示 */
  note?: string
}>()

const root = ref<HTMLElement | null>(null)

useGsapContext(root, ({ self }) => {
  gsap
    .timeline({ delay: 0.2 })
    .from('.hero-meta', { opacity: 0, y: 10, duration: 0.8, stagger: 0.06, ease: 'expo.out' })
    .from('.hero-sign', { opacity: 0, x: -12, duration: 0.9, ease: 'expo.out' }, 1.1)
    .from('.hero-intro', { opacity: 0, y: 18, duration: 1, ease: 'expo.out' }, 1.15)
    .from('.hero-cta', { opacity: 0, y: 18, duration: 0.9, stagger: 0.08, ease: 'expo.out' }, 1.25)
    .from('.hero-scroll', { opacity: 0, duration: 1 }, 1.6)

  // 圆相随滚动缓慢转动、下沉 —— 唯一一处视差，幅度克制
  gsap.to('.hero-enso', {
    yPercent: 14,
    rotate: 14,
    ease: 'none',
    scrollTrigger: { trigger: self, start: 'top top', end: 'bottom top', scrub: true },
  })
})
</script>

<template>
  <section
    ref="root"
    class="relative flex min-h-[calc(100svh-var(--header-h))] flex-col overflow-hidden"
  >
    <!--
      圆相：首页唯一的大面积朱砂，也是全站视觉签名。
      桌面端偏右压在标题后面，标题会叠在它上面；移动端缩小放到右上角做背景。
    -->
    <div
      class="hero-enso pointer-events-none absolute -right-[18vw] top-[8%] w-[78vw] max-w-[44rem] opacity-[0.9] sm:-right-[8vw] sm:w-[60vw] lg:right-[5vw] lg:top-[15%] lg:w-[36vw]"
      aria-hidden="true"
    >
      <HomeEnsoMark class="size-full" />
    </div>

    <div class="container-page relative flex flex-1 flex-col pb-10 pt-10 md:pt-16">
      <!-- 顶部一行元信息：像报头的期号栏 -->
      <div class="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-4">
        <p class="hero-meta eyebrow flex items-center gap-2.5">
          <span class="relative flex size-1.5" aria-hidden="true">
            <span class="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60" />
            <span class="relative inline-flex size-1.5 rounded-full bg-accent" />
          </span>
          个人站点 · 作品与笔记
        </p>
        <p v-if="motto" class="hero-meta eyebrow max-sm:hidden">{{ motto }}</p>
      </div>

      <div class="flex flex-1 flex-col justify-center py-14 md:py-20">
        <!--
          这里不能再套 overflow-hidden：SplitText 按字拆开后，中文的下沉笔画
          （「墨」「河」的下半部）会被裁掉。入场遮罩由 .split-line 负责。
          clause-safe：口号是短句排比，断行要落在标点上，别把「心若星河」拆开。
        -->
        <MotionSplitHeading
          :text="tagline"
          as="h1"
          clause-safe
          class="text-hero relative max-w-[14em]"
        />

        <!--
          下半区：引言 + 按钮在左（避开右侧圆相，文字不压在朱砂上），
          署名落在右下角圆相之外，像题跋落款。
        -->
        <div class="mt-12 grid grid-cols-1 gap-10 md:mt-16 md:grid-cols-12 md:items-end">
          <div class="md:col-span-6 lg:col-span-5">
            <p v-if="intro" class="hero-intro max-w-xl text-lg leading-[1.9] text-muted">
              {{ intro }}
            </p>

            <div class="mt-9 flex flex-wrap items-center gap-3">
              <MotionMagnetic :strength="0.18" class="hero-cta">
                <UiAppButton to="/posts" size="lg" class="group">
                  读读文章
                  <Icon
                    name="lucide:arrow-right"
                    class="size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
                  />
                </UiAppButton>
              </MotionMagnetic>
              <MotionMagnetic :strength="0.18" class="hero-cta">
                <UiAppButton to="/about" size="lg" variant="secondary">关于我</UiAppButton>
              </MotionMagnetic>
            </div>
          </div>

          <div
            v-if="note"
            class="hero-sign flex items-center gap-4 md:col-span-4 md:col-start-9 md:justify-end"
          >
            <span class="h-px w-10 bg-[var(--line-strong)]" aria-hidden="true" />
            <span class="font-hand text-[2rem] leading-none text-body">{{ note }}</span>
            <SharedSealStamp size="size-12" />
          </div>
        </div>
      </div>

      <!-- 滚动提示：一条会「流下去」的细线，比箭头图标安静 -->
      <div class="hero-scroll flex items-center gap-3 max-md:hidden" aria-hidden="true">
        <span class="relative block h-10 w-px overflow-hidden bg-hairline">
          <span class="scroll-drip absolute inset-x-0 top-0 h-1/2 bg-[var(--fg)]" />
        </span>
        <span class="eyebrow">向下 · Scroll</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
@keyframes drip {
  0% {
    transform: translateY(-100%);
  }
  100% {
    transform: translateY(200%);
  }
}
.scroll-drip {
  animation: drip 2.4s var(--ease-in-out-quart) infinite;
}
</style>
