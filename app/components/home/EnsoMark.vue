<script setup lang="ts">
/**
 * 圆相（ensō）。禅画里一笔画成的圆，起笔重、收笔飞白，留一道缺口。
 *
 * 实现：一条带粗细变化的闭合路径（外轮廓顺时针 + 内轮廓逆时针），
 * 再用同形状的描边做 stroke-dashoffset 「写」出来的入场。
 * 缺口在右上方 —— 圆相不画满，是「未完成」的意思，也给标题留出呼吸。
 *
 * 纯装饰：aria-hidden；关掉动效时直接显示完整的圆。
 */
const root = ref<SVGSVGElement | null>(null)

/*
 * 生成笔触外形。沿圆周采样，宽度按「起笔重 → 中段稳 → 收笔细」变化，
 * 再叠一点低频扰动，让边缘不像矢量工具画出来的那么规整。
 */
const N = 180
const START = -0.62 * Math.PI // 起笔位置（右上偏上）
const SWEEP = 1.86 * Math.PI // 不画满，留缺口
const R = 200
const C = 240

function width(t: number) {
  // t ∈ [0,1]：起笔 0~0.08 迅速变粗，0.75 后逐渐收细到飞白
  const head = Math.min(1, t / 0.08)
  const tail = t > 0.72 ? Math.max(0.08, 1 - (t - 0.72) / 0.28) : 1
  const wobble = 1 + 0.12 * Math.sin(t * 19) + 0.06 * Math.sin(t * 47 + 1.3)
  return 30 * head * tail ** 1.4 * wobble
}

const outline = (() => {
  const outer: string[] = []
  const inner: string[] = []
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const a = START + SWEEP * t
    // 圆心随笔势略微漂移，真正手画的圆不会是完美同心
    const r = R + 6 * Math.sin(t * 5.2)
    const w = width(t)
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    outer.push(`${(C + (r + w / 2) * cos).toFixed(1)},${(C + (r + w / 2) * sin).toFixed(1)}`)
    inner.push(`${(C + (r - w / 2) * cos).toFixed(1)},${(C + (r - w / 2) * sin).toFixed(1)}`)
  }
  return `M${outer.join('L')}L${inner.reverse().join('L')}Z`
})()

/** 入场用的中轴线：和笔触同一条轨迹，宽度取最大值，作为 mask 逐段露出 */
const spine = (() => {
  const pts: string[] = []
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const a = START + SWEEP * t
    const r = R + 6 * Math.sin(t * 5.2)
    pts.push(`${(C + r * Math.cos(a)).toFixed(1)},${(C + r * Math.sin(a)).toFixed(1)}`)
  }
  return `M${pts.join('L')}`
})()

const maskId = `enso-${useId()}`

onMounted(() => {
  const svg = root.value
  if (!svg || prefersReducedMotion()) return
  ensureGsap()
  const path = svg.querySelector<SVGPathElement>('.enso-spine')
  if (!path) return
  const len = path.getTotalLength()
  gsap.set(path, { strokeDasharray: len, strokeDashoffset: len })
  // 写一个圆大约 1.6 秒：前快后慢，像落笔后提腕收锋
  gsap.to(path, { strokeDashoffset: 0, duration: 1.8, delay: 0.35, ease: 'power2.inOut' })
})
</script>

<template>
  <svg
    ref="root"
    viewBox="0 0 480 480"
    fill="none"
    aria-hidden="true"
    class="overflow-visible"
  >
    <defs>
      <filter :id="`${maskId}-rough`" x="-10%" y="-10%" width="120%" height="120%">
        <!-- 毛边：笔触边缘被宣纸纤维吃进去的感觉 -->
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="5" />
      </filter>
      <mask :id="maskId" maskUnits="userSpaceOnUse" x="0" y="0" width="480" height="480">
        <!-- 遮罩按亮度取可见区域，白色是「显示」而不是主题色，不能用变量 -->
        <path
          class="enso-spine"
          :d="spine"
          stroke="#fff"
          stroke-width="44"
          stroke-linecap="round"
          fill="none"
        />
      </mask>
    </defs>
    <path
      :d="outline"
      fill="var(--accent-bright)"
      :filter="`url(#${maskId}-rough)`"
      :mask="`url(#${maskId})`"
    />
  </svg>
</template>
