<script setup lang="ts">
/**
 * 卡片封面。三件事：
 *
 * 1. 加载完成后从模糊淡入清晰（低清占位图先铺一层，没有就退到纸面）；
 * 2. 没有图、或者图挂了，底层永远有一块纸面首字（可换成调用方的 fallback），
 *    不会出现空白方块或浏览器的破图图标；
 * 3. 比例、圆角、悬停效果由调用方通过 class / img-class 传进来，组件不猜。
 *
 * SSR 默认按「已加载」渲染，避免无 JS 或检测失败时图片永远停在 opacity-0。
 */
const props = withDefaults(
  defineProps<{
    src?: string | null
    alt?: string
    sizes?: string
    priority?: boolean
    /** 低清占位图（data URI 或小图 URL），先于大图出现 */
    blurSrc?: string | null
    /** 兜底显示的首字，一般传标题首字 */
    glyph?: string
    /** 兜底左侧色条的颜色 */
    accent?: string
    /** 纸面 / 墨面，视频封面用墨面 */
    tone?: 'paper' | 'ink'
    /** 附加到 <img> 上的 class，例如 group-hover:scale-[1.035] */
    imgClass?: string
  }>(),
  {
    src: null,
    alt: '',
    sizes: '100vw',
    priority: false,
    blurSrc: null,
    glyph: '·',
    accent: '',
    tone: 'paper',
    imgClass: '',
  },
)

const root = ref<HTMLElement | null>(null)
/** SSR 先按已加载渲染；挂载后再根据真实加载状态决定要不要藏起来等 load */
const loaded = ref(true)
const failed = ref(false)
const blurFailed = ref(false)

const frameTone = computed(() =>
  props.tone === 'ink' ? 'bg-[var(--surface-ink)]' : 'bg-subtle',
)

function syncImageState() {
  const el = root.value?.querySelector<HTMLImageElement>('img[data-cover-img]')
  if (!el) return
  if (!el.complete) {
    loaded.value = false
    return
  }
  if (el.naturalWidth > 0) loaded.value = true
  else failed.value = true
}

onMounted(syncImageState)

watch(
  () => props.src,
  () => {
    failed.value = false
    blurFailed.value = false
    loaded.value = true
    nextTick(syncImageState)
  },
)
</script>

<template>
  <div ref="root" :class="['relative isolate overflow-hidden', frameTone]">
    <!--
      兜底层一直存在：加载中、无图、加载失败都靠它撑住版面。
      用 -z-10 压在图片下面（isolate 把负层级关在这张卡片里），
      图片完全显示后自然被盖住，不会重复出现。
    -->
    <div
      class="texture-grain pointer-events-none absolute inset-0 -z-10 grid place-items-center overflow-hidden"
      aria-hidden="true"
    >
      <slot name="fallback">
        <span
          v-if="glyph"
          class="font-serif text-[clamp(5.5rem,12vw,9rem)] leading-none text-[var(--fg)] opacity-[0.86]"
        >
          {{ glyph }}
        </span>
      </slot>
      <span
        v-if="accent"
        class="absolute inset-y-0 left-0 w-1"
        :style="{ backgroundColor: accent }"
      />
    </div>

    <!-- 低清占位：先给一块放大的模糊色块，再让大图盖上来 -->
    <img
      v-if="blurSrc && !blurFailed && !failed"
      :src="blurSrc"
      alt=""
      aria-hidden="true"
      class="absolute inset-0 -z-10 size-full scale-110 object-cover blur-xl"
      @error="blurFailed = true"
    />

    <NuxtImg
      v-if="src && !failed"
      :src="src"
      :alt="alt"
      :sizes="sizes"
      :loading="priority ? 'eager' : 'lazy'"
      :fetchpriority="priority ? 'high' : 'auto'"
      decoding="async"
      data-cover-img
      :class="[
        'size-full object-cover motion-safe:transition-[filter,opacity,transform] motion-safe:duration-700 motion-safe:ease-[var(--ease-out-expo)]',
        loaded ? 'opacity-100 blur-0' : 'opacity-0 blur-lg',
        imgClass,
      ]"
      @load="loaded = true"
      @error="failed = true"
    />

    <!-- 卡片自己的浮层：悬停箭头、播放键、渐变遮罩 -->
    <slot />
  </div>
</template>
