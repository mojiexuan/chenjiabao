<script setup lang="ts">
/**
 * 朱文印章。全站的「签名」元素，出现在页脚落款、首页署名旁。
 *
 * 四字 2×2 是传统印章的版式：先读右列（上→下），再读左列。
 * 站名三个字时自动补一个「印」凑满四格。
 * 纯装饰，aria-hidden；不承载任何需要被读到的信息。
 *
 * 字号用容器查询单位（cqw）跟着印面大小走，所以印章多大都不用另调字号。
 * 不用 writing-mode 竖排：它会翻转 grid 的行列语义，2×2 排布直接乱掉（踩过）。
 */
const props = withDefaults(
  defineProps<{
    text?: string
    /** 边长，Tailwind 尺寸类 */
    size?: string
  }>(),
  { size: 'size-20' },
)

const settings = useSettings()

/** 按「右列上、右列下、左列上、左列下」的阅读序，换算成网格的行优先填充序 */
const cells = computed(() => {
  const raw = Array.from((props.text ?? settings.value.siteName).slice(0, 4))
  const c = raw.length === 3 ? [...raw, '印'] : raw
  if (c.length < 4) return c
  return [c[2], c[0], c[3], c[1]]
})
</script>

<template>
  <span
    aria-hidden="true"
    :class="[
      'seal relative inline-block shrink-0 rotate-[-4deg] rounded-[6px] bg-[var(--accent-bright)] text-[var(--color-paper)]',
      size,
    ]"
  >
    <!-- 内框：印章刻边，外面留一圈朱底 -->
    <span class="absolute inset-[7%] rounded-[3px] border-[1.5px] border-current opacity-85" />
    <span
      class="absolute inset-[12%] grid grid-cols-2 grid-rows-2 place-items-center font-serif font-semibold leading-none"
      style="font-size: 30cqw"
    >
      <span v-for="(c, i) in cells" :key="i">{{ c }}</span>
    </span>
  </span>
</template>

<style scoped>
.seal {
  container-type: size;
  /*
   * 印泥不会盖得均匀：用一层噪点蒙版吃掉一些像素，做出「盖上去」的质感。
   * mask 不支持的浏览器就是一枚干净的方印，同样成立。
   */
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.4' numOctaves='2' seed='7'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -2.4 2.15'/%3E%3C/filter%3E%3Crect width='80' height='80' filter='url(%23n)'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.4' numOctaves='2' seed='7'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -2.4 2.15'/%3E%3C/filter%3E%3Crect width='80' height='80' filter='url(%23n)'/%3E%3C/svg%3E");
  -webkit-mask-size: 100% 100%;
  mask-size: 100% 100%;
}
</style>
