<script setup lang="ts">
import { HERO_MIN_HEIGHT } from '#shared/constants/media'

/**
 * 文章头部：封面作为通栏背景，文字压在上面。
 *
 * 原来的做法是「头部色块 + 正文上方一张独立封面图」，占掉一屏还把标题和正文推开。
 * 现在封面退到背景层，加模糊和压暗保证文字可读 —— 封面提供氛围，不抢注意力。
 * 没有封面时不再垫一块灰底，就是纸面本身 + 底部一条深色发丝线，和内页 PageHeader 同一语言。
 *
 * 高度不用固定宽高比：通栏是文字的背景，高度该由文字撑开。
 * 按比例算的话长标题会溢出、短标题留一大片空白。
 */
type Cover = { url: string; width?: number | null; height?: number | null }

const props = defineProps<{
  covers: Cover[]
  title: string
  excerpt: string | null
}>()

const hasCover = computed(() => props.covers.length > 0)

/* ---------------------------- 多封面轮播 ---------------------------- */

const index = ref(0)
let timer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  // 关了动效偏好就不自动轮播，只显示第一张
  if (props.covers.length < 2 || prefersReducedMotion()) return

  // 6 秒一张。背景轮播比内容轮播要慢得多，快了会让人分神
  timer = setInterval(() => {
    index.value = (index.value + 1) % props.covers.length
  }, 6000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  timer = null
})

function show(i: number) {
  index.value = i
  // 手动切换后停掉自动轮播，别跟用户抢控制权
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}
</script>

<template>
  <header
    :class="[
      'relative isolate flex items-end overflow-hidden',
      hasCover ? [HERO_MIN_HEIGHT, 'bg-[var(--surface-ink)] text-white'] : '',
    ]"
  >
    <!-- ---------- 背景层 ---------- -->
    <template v-if="hasCover">
      <TransitionGroup
        enter-from-class="opacity-0"
        enter-active-class="transition-opacity duration-[1200ms] ease-linear"
        leave-to-class="opacity-0"
        leave-active-class="transition-opacity duration-[1200ms] ease-linear"
      >
        <div v-for="(c, i) in covers" v-show="i === index" :key="c.url" class="absolute inset-0 -z-10">
          <NuxtImg
            :src="c.url"
            alt=""
            aria-hidden="true"
            :loading="i === 0 ? 'eager' : 'lazy'"
            :fetchpriority="i === 0 ? 'high' : 'low'"
            sizes="100vw"
            class="size-full scale-105 object-cover"
          />
        </div>
      </TransitionGroup>

      <!--
        两层叠加：模糊+压暗保证文字对比度，底部再加一道渐变让文字区更实。
        用 backdrop-blur 而不是给图片加 blur —— 后者会在边缘露出未模糊的像素。
      -->
      <div
        aria-hidden="true"
        class="absolute inset-0 -z-10 bg-black/45 backdrop-blur-[6px] backdrop-saturate-[1.15]"
      />
      <div
        aria-hidden="true"
        class="absolute inset-x-0 bottom-0 -z-10 h-2/3 bg-gradient-to-t from-black/70 to-transparent"
      />
    </template>

    <!-- ---------- 文字层 ---------- -->
    <!-- 和正文同一条列宽基准（container-reading），头部和正文左边缘对齐 -->
    <div :class="['container-reading w-full', hasCover ? 'pb-12 pt-16 md:pb-16' : 'pb-12 pt-12 md:pb-16 md:pt-20']">
      <slot name="breadcrumb" />

      <slot name="meta" />

      <!-- 文章标题是全站第二大的字，仅次于首页口号；限宽 18em 让长标题在两三行内收住 -->
      <h1
        :class="[
          'mt-6 max-w-[18em] text-balance font-serif text-[clamp(2rem,4.2vw,3.5rem)] leading-[1.22]',
          hasCover && '[text-shadow:0_1px_24px_rgba(0,0,0,0.35)]',
        ]"
      >
        {{ title }}
      </h1>

      <p
        v-if="excerpt"
        :class="[
          'mt-6 max-w-2xl text-lg leading-[1.8]',
          hasCover ? 'text-white/85' : 'text-muted',
        ]"
      >
        {{ excerpt }}
      </p>

      <slot name="footer" />

      <!-- 多封面时给一排短线，可点；单封面不显示 -->
      <div v-if="covers.length > 1" class="mt-8 flex gap-1.5">
        <button
          v-for="(c, i) in covers"
          :key="c.url"
          type="button"
          :aria-label="`显示第 ${i + 1} 张封面`"
          :aria-current="i === index"
          class="grid h-6 place-items-center"
          @click="show(i)"
        >
          <span
            :class="[
              'block h-0.5 rounded-full transition-all duration-500',
              i === index ? 'w-8 bg-white' : 'w-4 bg-white/40 hover:bg-white/70',
            ]"
          />
        </button>
      </div>

      <div v-if="!hasCover" class="mt-12 h-px bg-[var(--line-strong)] md:mt-16" aria-hidden="true" />
    </div>
  </header>
</template>
