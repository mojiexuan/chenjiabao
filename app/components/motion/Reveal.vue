<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    /** 子元素依次入场的间隔，0 表示整块一起动 */
    stagger?: number
    y?: number
    delay?: number
    /** 选中子元素的 CSS 选择器，默认动整个容器 */
    selector?: string
    as?: string
  }>(),
  { stagger: 0, y: 24, delay: 0, as: 'div' },
)

const root = ref<HTMLElement | null>(null)
let anim: gsap.core.Tween | null = null

onMounted(() => {
  const el = root.value
  if (!el) return

  ensureGsap()

  const targets = props.selector ? Array.from(el.querySelectorAll(props.selector)) : [el]
  if (!targets.length) return

  if (prefersReducedMotion()) {
    gsap.set(targets, { opacity: 1, y: 0 })
    return
  }

  anim = gsap.fromTo(
    targets,
    { opacity: 0, y: props.y },
    {
      opacity: 1,
      y: 0,
      duration: 0.9,
      delay: props.delay,
      stagger: props.stagger,
      ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 88%', once: true },
    },
  )
})

onBeforeUnmount(() => {
  anim?.scrollTrigger?.kill()
  anim?.kill()
  anim = null
})
</script>

<template>
  <component :is="as" ref="root" :class="selector ? undefined : 'gsap-reveal'">
    <slot />
  </component>
</template>
