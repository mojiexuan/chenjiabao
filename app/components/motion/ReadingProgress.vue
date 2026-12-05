<script setup lang="ts">
const props = withDefaults(defineProps<{ target?: string }>(), { target: 'article' })

const bar = ref<HTMLElement | null>(null)
let trigger: ScrollTrigger | null = null

onMounted(() => {
  const el = bar.value
  const article = document.querySelector(props.target)
  if (!el || !article) return

  ensureGsap()
  gsap.set(el, { scaleX: 0, transformOrigin: 'left center' })

  trigger = ScrollTrigger.create({
    trigger: article,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (self) => gsap.set(el, { scaleX: self.progress }),
  })
})

onBeforeUnmount(() => {
  trigger?.kill()
  trigger = null
})
</script>

<template>
  <div
    class="fixed left-0 top-0 z-50 h-[2px] w-full bg-transparent"
    role="progressbar"
    aria-label="阅读进度"
  >
    <div ref="bar" class="h-full w-full bg-accent" />
  </div>
</template>
