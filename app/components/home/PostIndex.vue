<script setup lang="ts">
/**
 * 目录式文章列表：一行一篇，编号 · 标题 · 分类 · 日期。
 * 桌面端悬停时，封面缩略图跟着指针浮出（有封面才出），
 * 让纯文字列表在交互时才「显影」—— 平时安静，碰到才有画面。
 */
type Item = {
  id: number
  slug: string
  title: string
  coverImage: string | null
  publishedAt: string | Date | null
  readingTime: number
  category?: { name: string; color: string } | null
}

const props = defineProps<{ items: Item[] }>()

const root = ref<HTMLElement | null>(null)
const preview = ref<HTMLElement | null>(null)
const activeCover = ref<string | null>(null)

let xTo: ((v: number) => void) | null = null
let yTo: ((v: number) => void) | null = null
let enabled = false

onMounted(() => {
  // 只在有精确指针的设备上启用；触屏点一下就跳转，不需要预览
  enabled = window.matchMedia('(hover: hover) and (pointer: fine)').matches && !prefersReducedMotion()
  if (!enabled || !preview.value) return
  ensureGsap()
  xTo = gsap.quickTo(preview.value, 'x', { duration: 0.6, ease: 'power3.out' })
  yTo = gsap.quickTo(preview.value, 'y', { duration: 0.6, ease: 'power3.out' })
})

function onMove(e: MouseEvent) {
  if (!enabled || !root.value) return
  const rect = root.value.getBoundingClientRect()
  xTo?.(e.clientX - rect.left)
  yTo?.(e.clientY - rect.top)
}

function onEnter(item: Item) {
  if (!enabled) return
  activeCover.value = item.coverImage
}

function onLeave() {
  activeCover.value = null
}

const iso = (d: Item['publishedAt']) =>
  !d ? undefined : typeof d === 'string' ? d : d.toISOString()

const count = computed(() => props.items.length)
</script>

<template>
  <div ref="root" class="relative" @mousemove="onMove" @mouseleave="onLeave">
    <ol class="border-t border-[var(--line-strong)]">
      <li v-for="(p, i) in items" :key="p.id" data-row class="gsap-reveal border-b border-hairline">
        <NuxtLink
          :to="`/posts/${p.slug}`"
          class="group grid grid-cols-[2.5rem_1fr_auto] items-baseline gap-x-4 py-7 md:grid-cols-[4rem_1fr_10rem_8rem_2rem] md:gap-x-6 md:py-9"
          @mouseenter="onEnter(p)"
        >
          <span class="eyebrow tabular-nums" aria-hidden="true">
            {{ pad2(count - i) }}
          </span>

          <h3
            class="min-w-0 truncate font-serif text-xl leading-snug max-md:col-span-2 transition-[transform,color] duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-2 md:text-[1.75rem]"
          >
            {{ p.title }}
          </h3>

          <span class="eyebrow inline-flex items-center gap-2 max-md:col-start-2 max-md:row-start-2 max-md:mt-3">
            <span
              v-if="p.category"
              class="size-1.5 rounded-full"
              :style="{ backgroundColor: p.category.color }"
              aria-hidden="true"
            />
            {{ p.category?.name ?? '未分类' }}
          </span>

          <time
            :datetime="iso(p.publishedAt)"
            class="eyebrow tabular-nums max-md:col-start-3 max-md:row-start-2 max-md:mt-3 max-md:text-right"
          >
            {{ formatDate(p.publishedAt, DATE_DOT) }}
          </time>

          <!-- 外包一层再隐藏：Icon 自带 display，直接加 max-md:hidden 压不住 -->
          <span class="justify-self-end max-md:hidden" aria-hidden="true">
            <Icon
              name="lucide:arrow-up-right"
              class="size-5 text-faint transition-[color,transform] duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-45 group-hover:text-accent"
            />
          </span>
        </NuxtLink>
      </li>
    </ol>

    <!-- 跟随指针的封面预览。pointer-events-none，不挡住下面的链接 -->
    <div
      ref="preview"
      class="pointer-events-none absolute left-0 top-0 z-10 hidden md:block"
      aria-hidden="true"
    >
      <div
        :class="[
          'aspect-[4/3] w-64 -translate-x-1/2 -translate-y-[115%] overflow-hidden rounded-[var(--radius-media)] bg-subtle transition-[opacity,scale] duration-500 ease-[var(--ease-out-expo)]',
          activeCover ? 'scale-100 opacity-100' : 'scale-90 opacity-0',
        ]"
      >
        <img v-if="activeCover" :src="activeCover" alt="" class="size-full object-cover" />
      </div>
    </div>
  </div>
</template>
