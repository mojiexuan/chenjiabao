<script setup lang="ts">
type Photo = {
  id: number
  url: string
  width: number
  height: number
  caption: string | null
  location: string | null
}

const props = defineProps<{ photos: Photo[]; index: number }>()
const emit = defineEmits<{ close: []; navigate: [index: number] }>()

const overlay = ref<HTMLElement | null>(null)
const photo = computed(() => props.photos[props.index])

function next() {
  emit('navigate', (props.index + 1) % props.photos.length)
}
function prev() {
  emit('navigate', (props.index - 1 + props.photos.length) % props.photos.length)
}

onKeyStroke('Escape', () => emit('close'))
onKeyStroke('ArrowRight', next)
onKeyStroke('ArrowLeft', prev)

// 手势滑动切图
const { direction, isSwiping } = usePointerSwipe(overlay, { threshold: 60 })
watch(isSwiping, (swiping) => {
  if (swiping) return
  if (direction.value === 'left') next()
  else if (direction.value === 'right') prev()
})

onMounted(() => {
  document.body.style.overflow = 'hidden'
  const el = overlay.value
  if (!el || prefersReducedMotion()) return
  ensureGsap()
  gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.3 })
  gsap.fromTo(
    el.querySelector('[data-figure]'),
    { scale: 0.94, opacity: 0 },
    { scale: 1, opacity: 1, duration: 0.5, ease: 'power3.out' },
  )
})

onBeforeUnmount(() => {
  document.body.style.overflow = ''
})
</script>

<template>
  <div
    ref="overlay"
    role="dialog"
    aria-modal="true"
    aria-label="图片查看器"
    class="fixed inset-0 z-[60] flex items-center justify-center bg-black/92 backdrop-blur-sm"
  >
    <button
      type="button"
      aria-label="关闭"
      class="absolute right-4 top-4 z-10 grid size-11 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
      @click="emit('close')"
    >
      <Icon name="lucide:x" class="size-5" />
    </button>

    <template v-if="photos.length > 1">
      <button
        type="button"
        aria-label="上一张"
        class="absolute left-3 z-10 grid size-11 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 md:left-6"
        @click="prev"
      >
        <Icon name="lucide:chevron-left" class="size-6" />
      </button>
      <button
        type="button"
        aria-label="下一张"
        class="absolute right-3 z-10 grid size-11 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 md:right-6"
        @click="next"
      >
        <Icon name="lucide:chevron-right" class="size-6" />
      </button>
    </template>

    <figure
      v-if="photo"
      data-figure
      class="flex max-h-[92dvh] max-w-[92vw] flex-col items-center gap-4"
    >
      <NuxtImg
        :key="photo.id"
        :src="photo.url"
        :alt="photo.caption || '照片'"
        :width="photo.width"
        :height="photo.height"
        sizes="92vw"
        loading="eager"
        class="max-h-[80dvh] w-auto rounded-[var(--radius-media)] object-contain"
      />
      <figcaption class="flex flex-wrap items-center justify-center gap-3 text-center text-sm text-white/70">
        <span v-if="photo.caption">{{ photo.caption }}</span>
        <span v-if="photo.location" class="text-white/45">· {{ photo.location }}</span>
        <span class="tabular-nums text-white/45">{{ index + 1 }} / {{ photos.length }}</span>
      </figcaption>
    </figure>

    <!-- 点击空白处关闭 -->
    <button
      type="button"
      aria-hidden="true"
      tabindex="-1"
      class="absolute inset-0 -z-10 cursor-zoom-out"
      @click="emit('close')"
    />
  </div>
</template>
