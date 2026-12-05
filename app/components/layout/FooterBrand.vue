<script setup lang="ts">
/**
 * 页脚的超大站名 + 印章。
 *
 * 交互是「墨字遇朱」：指针扫过时，离指针最近的几个字微微抬起、朝两侧偏转，
 * 同时从墨色晕成朱砂色，像笔锋带起的一点印泥；指针一进来，右上角的印章「盖」一下。
 * 触屏没有悬停，就改成点一下从左到右起一道波。
 *
 * 只动 transform 和 opacity：朱色是叠在每个字上面的第二层，调它的透明度，
 * 不去插值 CSS 变量颜色（GSAP 插值不了 var()，而且换主题时会卡在旧色上）。
 * 字本身没有 overflow-hidden，抬起的字头不会被切掉。
 */
const props = defineProps<{ text: string }>()

const chars = computed(() => Array.from(props.text))

const root = ref<HTMLElement | null>(null)
const seal = ref<HTMLElement | null>(null)

type Glyph = {
  el: HTMLElement
  ink: HTMLElement
  y: (v: number) => void
  r: (v: number) => void
  o: (v: number) => void
  /** 字中心相对视口的横坐标，进入时量一次 */
  cx: number
  w: number
}

let glyphs: Glyph[] = []
let finePointer = false
let reduced = true

onMounted(() => {
  reduced = prefersReducedMotion()
  if (reduced || !root.value) return
  finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches
  ensureGsap()

  glyphs = Array.from(root.value.querySelectorAll<HTMLElement>('[data-glyph]')).map((el) => {
    const ink = el.querySelector<HTMLElement>('[data-ink]')!
    const opts = { duration: 0.6, ease: 'power3.out' }
    return {
      el,
      ink,
      y: gsap.quickTo(el, 'yPercent', opts),
      r: gsap.quickTo(el, 'rotation', opts),
      o: gsap.quickTo(ink, 'opacity', { duration: 0.45, ease: 'power3.out' }),
      cx: 0,
      w: 1,
    }
  })
})

onBeforeUnmount(() => {
  if (!glyphs.length) return
  gsap.killTweensOf(glyphs.flatMap((g) => [g.el, g.ink]))
  if (seal.value) gsap.killTweensOf(seal.value)
})

/** 进入时量一次每个字的位置。字号随视口变，所以不在挂载时缓存 */
function measure() {
  for (const g of glyphs) {
    const rect = g.el.getBoundingClientRect()
    g.cx = rect.left + rect.width / 2
    g.w = rect.width
  }
}

function onEnter() {
  if (!finePointer || !glyphs.length) return
  measure()
  stamp()
}

function onMove(e: PointerEvent) {
  if (!finePointer || e.pointerType !== 'mouse') return
  for (const g of glyphs) {
    const d = (e.clientX - g.cx) / g.w
    // 高斯衰减：正对指针的字影响最大，隔一个字只剩三成多，再远基本不动
    const k = Math.exp(-(d * d) / 1.1)
    g.y(-11 * k)
    // 指针在字的右边，字就往左偏 —— 像被指针「推」开
    g.r(Math.max(-1, Math.min(1, -d)) * 7 * k)
    g.o(k)
  }
}

function onLeave() {
  // 触屏抬手后也会触发 pointerleave，这时归位会和点击的波动抢同一个属性
  if (!finePointer) return
  for (const g of glyphs) {
    g.y(0)
    g.r(0)
    g.o(0)
  }
}

/** 盖章：先压下去一点，再用 expo 弹回原位 */
function stamp() {
  if (!seal.value) return
  // overwrite 是 tween 的选项，timeline 不认，连续触发时要自己先杀掉上一次
  gsap.killTweensOf(seal.value)
  gsap
    .timeline()
    .to(seal.value, { scale: 0.86, rotation: -5, duration: 0.16, ease: 'power4.inOut' })
    .to(seal.value, { scale: 1, rotation: 0, duration: 1.1, ease: 'expo.out' })
}

/** 触屏：点一下，从左到右起一道波，字依次抬起、染朱再落回 */
function onTap(e: PointerEvent) {
  if (finePointer || e.pointerType === 'mouse' || !glyphs.length) return
  gsap.killTweensOf(glyphs.flatMap((g) => [g.el, g.ink]))
  glyphs.forEach((g, i) => {
    gsap
      .timeline({ delay: i * 0.07 })
      .to(g.el, { yPercent: -10, duration: 0.35, ease: 'power4.inOut' })
      .to(g.el, { yPercent: 0, duration: 0.9, ease: 'expo.out' })
    gsap
      .timeline({ delay: i * 0.07 })
      .to(g.ink, { opacity: 1, duration: 0.35, ease: 'power4.inOut' })
      .to(g.ink, { opacity: 0, duration: 1.2, ease: 'expo.out' }, '+=0.15')
  })
  stamp()
}
</script>

<template>
  <!-- 整块是装饰（站名在页头、版权行里都有文字版），所以 aria-hidden，也不进 tab 序 -->
  <div
    ref="root"
    class="relative mt-20 select-none md:mt-28"
    aria-hidden="true"
    @pointerenter="onEnter"
    @pointermove="onMove"
    @pointerleave="onLeave"
    @pointerup="onTap"
  >
    <p
      class="font-serif text-[clamp(5rem,22vw,20rem)] font-medium leading-[0.85] tracking-[0.04em] text-[var(--surface-ink-fg)]"
    >
      <span
        v-for="(c, i) in chars"
        :key="i"
        data-glyph
        class="relative inline-block origin-[50%_85%] will-change-transform"
      >
        <span class="opacity-[0.92]">{{ c }}</span>
        <!-- 朱色层：叠在原字正上方，平时透明 -->
        <span data-ink class="absolute inset-0 text-[var(--accent-bright)] opacity-0">{{ c }}</span>
      </span>
    </p>
    <!-- 印章压在站名右上，像落款后补的一方印。外包一层负责定位和「盖章」动作，印章组件自身保持 relative -->
    <span ref="seal" class="absolute right-[2%] top-[6%] max-md:hidden">
      <SharedSealStamp size="size-24" />
    </span>
  </div>
</template>
