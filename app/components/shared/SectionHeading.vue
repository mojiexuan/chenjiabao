<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    eyebrow?: string
    title: string
    description?: string
    to?: string
    linkLabel?: string
    /** 章节序号，传 1 显示 01。纯装饰，不进无障碍朗读 */
    index?: number
  }>(),
  { linkLabel: '查看全部' },
)

const num = computed(() =>
  props.index === undefined ? null : pad2(props.index),
)
</script>

<template>
  <!--
    编辑式章节头：顶部一条深色发丝线把章节「切开」，
    左侧 3 栏放编号和眉标（像书页边注），右侧 9 栏放标题。
    窄屏退化为上下堆叠。
  -->
  <div class="mb-12 grid grid-cols-1 gap-x-8 gap-y-5 border-t border-[var(--line-strong)] pt-5 md:mb-16 md:grid-cols-12">
    <p v-if="num || eyebrow" class="eyebrow flex items-center gap-3 md:col-span-3 md:pt-2">
      <span v-if="num" class="text-accent" aria-hidden="true">{{ num }}</span>
      <span v-if="num && eyebrow" class="h-px w-6 bg-[var(--line-strong)]" aria-hidden="true" />
      <span v-if="eyebrow">{{ eyebrow }}</span>
    </p>

    <div
      :class="[
        'flex flex-wrap items-end justify-between gap-x-8 gap-y-4',
        num || eyebrow ? 'md:col-span-9' : 'md:col-span-12',
      ]"
    >
      <div class="min-w-0">
        <h2 class="text-display-sm">{{ title }}</h2>
        <p v-if="description" class="mt-4 max-w-lg leading-relaxed text-muted">{{ description }}</p>
      </div>

      <NuxtLink
        v-if="to"
        :to="to"
        class="group inline-flex shrink-0 items-center gap-2 pb-1.5 text-sm text-body"
      >
        <span class="link-line">{{ linkLabel }}</span>
        <span
          class="grid size-8 place-items-center rounded-full border border-[var(--line-strong)] transition-[background-color,border-color,color] duration-300 group-hover:border-[var(--fg)] group-hover:bg-[var(--fg)] group-hover:text-[var(--bg)]"
          aria-hidden="true"
        >
          <Icon
            name="lucide:arrow-right"
            class="size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-rotate-45"
          />
        </span>
      </NuxtLink>
    </div>
  </div>
</template>
