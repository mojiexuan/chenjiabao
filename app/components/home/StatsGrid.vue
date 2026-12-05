<script setup lang="ts">
const props = defineProps<{
  items: { label: string; value: number }[]
}>()

const root = ref<HTMLElement | null>(null)

/*
 * 数字直接渲染在模板里，不靠动画写入。
 *
 * 原来模板写死 0、真值只放在 data-value 上，等 GSAP 的 onUpdate 填进 DOM ——
 * 于是关掉动效偏好时 useGsapContext 直接 return，数字永远停在 0；
 * SSR 出来的 HTML 也是 0，爬虫和禁用 JS 的访客看到的同样是 0。
 * 动画不该承载信息，所以改成：默认就是真值，只在真要播时才回到 0 数上去。
 */
useGsapContext(root, ({ self }) => {
  self.querySelectorAll<HTMLElement>('[data-value]').forEach((node) => {
    const target = Number(node.dataset.value ?? 0)
    const obj = { n: 0 }
    gsap.to(obj, {
      n: target,
      duration: 1.6,
      ease: 'power2.out',
      // 归零放在 onStart 而不是初始值：ScrollTrigger 没触发时数字保持真值
      onStart: () => {
        node.textContent = '0'
      },
      onUpdate: () => {
        node.textContent = Math.round(obj.n).toLocaleString('zh-CN')
      },
      scrollTrigger: { trigger: node, start: 'top 92%', once: true },
    })
  })
})
</script>

<template>
  <!--
    账簿式数字行：不用卡片框，只用竖向发丝线分栏，数字压到最大。
    数字是这一行的主角，标签用眉标缩到最小 —— 两者字号差 6 倍以上。
  -->
  <dl
    ref="root"
    class="grid grid-cols-2 border-y border-[var(--line-strong)] md:grid-cols-4"
  >
    <div
      v-for="(s, i) in props.items"
      :key="s.label"
      :class="[
        // 分栏线统一由 border-color 一处给定，各断点只开关宽度，避免颜色类互相覆盖
        'flex flex-col justify-between gap-6 border-hairline py-7 md:py-10',
        i % 2 === 1 ? 'border-l pl-5' : 'pl-1',
        i >= 2 && 'max-md:border-t',
        i === 2 && 'md:border-l',
        i > 0 ? 'md:pl-6' : 'md:pl-0',
        'md:pr-6',
      ]"
    >
      <dt class="eyebrow flex items-center gap-2">
        <span class="text-accent">{{ pad2(i + 1) }}</span>
        {{ s.label }}
      </dt>
      <dd class="font-serif text-5xl font-normal leading-none tabular-nums tracking-tight md:text-6xl">
        <span :data-value="s.value">{{ s.value.toLocaleString('zh-CN') }}</span>
      </dd>
    </div>
  </dl>
</template>
