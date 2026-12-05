<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    text: string
    as?: string
    delay?: number
    /** 中文按字拆，英文按词拆效果更自然 */
    by?: 'chars' | 'words' | 'lines'
    /**
     * 只允许在标点处换行，短句整块移动。
     *
     * 需要它是因为 SplitText 按字拆之后每个字都是独立元素，
     * 断行发生在元素之间 —— CSS 的 word-break: keep-all 对此无效
     * （它只管文本节点内部）。这里把短句包进 nowrap 容器，
     * 才能真正阻止「心若星 / 河」这种把词拆开的断法。
     */
    clauseSafe?: boolean
  }>(),
  { as: 'h1', delay: 0, by: 'chars', clauseSafe: false },
)

/**
 * 按中文标点切成短句，标点跟在前一句末尾（中文标点不该出现在行首）。
 * 用 lookbehind 保留分隔符；空段过滤掉，避免连续标点产生空 span。
 */
const clauses = computed(() =>
  props.clauseSafe
    ? props.text.split(/(?<=[，。、；：！？…—])/).filter((s) => s.length > 0)
    : [],
)

const el = ref<HTMLElement | null>(null)
let split: SplitText | null = null
let ctx: gsap.Context | null = null

function play() {
  const node = el.value
  if (!node) return

  ensureGsap()

  if (prefersReducedMotion()) {
    gsap.set(node, { visibility: 'visible', opacity: 1 })
    return
  }

  ctx = gsap.context(() => {
    // 按字拆时也要拆出行，这样遮罩能加在行上：
    // 字符从下方滑入需要裁剪，但裁剪必须以行为单位，
    // 加在字符上会把中文的下沉笔画切掉。
    split = new SplitText(node, {
      type: props.by === 'chars' ? 'lines,chars' : props.by,
      linesClass: 'split-line',
    })
    const targets =
      props.by === 'chars' ? split.chars : props.by === 'words' ? split.words : split.lines

    gsap.set(node, { visibility: 'visible' })
    gsap.from(targets, {
      yPercent: 110,
      opacity: 0,
      duration: 1,
      delay: props.delay,
      ease: 'power4.out',
      stagger: props.by === 'chars' ? 0.028 : 0.06,
    })
  }, node)
}

function cleanup() {
  split?.revert()
  split = null
  ctx?.revert()
  ctx = null
}

onMounted(play)
onBeforeUnmount(cleanup)

// 路由切换复用组件时，文字变了要重播
watch(
  () => props.text,
  async () => {
    cleanup()
    await nextTick()
    play()
  },
)
</script>

<template>
  <!--
    clauseSafe 时按短句包一层 nowrap span。
    SplitText 会在这些 span 内部继续按字拆，nowrap 依然生效，
    于是断点只出现在 span 之间（也就是标点处）。
  -->
  <!-- prettier-ignore -->
  <component :is="as" v-if="clauseSafe" ref="el" class="gsap-split"
    ><span v-for="(c, i) in clauses" :key="i" class="whitespace-nowrap">{{ c }}</span></component
  >
  <component :is="as" v-else ref="el" class="gsap-split">{{ text }}</component>
</template>
