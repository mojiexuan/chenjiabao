<script setup lang="ts">
const props = withDefaults(defineProps<{ strength?: number }>(), { strength: 0.25 })

const el = ref<HTMLElement | null>(null)
let cleanup: (() => void) | null = null

onMounted(() => {
  const node = el.value
  if (!node || prefersReducedMotion()) return
  // 触屏设备没有 hover，直接跳过
  if (!window.matchMedia('(hover: hover)').matches) return

  ensureGsap()

  const xTo = gsap.quickTo(node, 'x', { duration: 0.5, ease: 'power3.out' })
  const yTo = gsap.quickTo(node, 'y', { duration: 0.5, ease: 'power3.out' })

  const onMove = (e: MouseEvent) => {
    const rect = node.getBoundingClientRect()
    xTo((e.clientX - (rect.left + rect.width / 2)) * props.strength)
    yTo((e.clientY - (rect.top + rect.height / 2)) * props.strength)
  }
  const onLeave = () => {
    xTo(0)
    yTo(0)
  }

  node.addEventListener('mousemove', onMove)
  node.addEventListener('mouseleave', onLeave)

  cleanup = () => {
    node.removeEventListener('mousemove', onMove)
    node.removeEventListener('mouseleave', onLeave)
    gsap.killTweensOf(node)
  }
})

onBeforeUnmount(() => cleanup?.())
</script>

<template>
  <div ref="el" class="inline-block">
    <slot />
  </div>
</template>
