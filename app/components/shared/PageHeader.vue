<script setup lang="ts">
defineProps<{
  eyebrow?: string
  title: string
  description?: string | null
  /** 右下角的计数或补充信息，如「共 6 篇」。不填不显示 */
  meta?: string | null
}>()
</script>

<template>
  <!--
    内页标题区。不再用灰底色块 + 斜线装饰把它「框」出来 ——
    靠超大标题和留白本身建立层级，底部一条深色发丝线收住。
    栅格：眉标占左 3 栏（边注位），标题和描述占右 9 栏，与 SectionHeading 同一套。
  -->
  <header class="container-page pb-12 pt-14 md:pb-16 md:pt-24">
    <div class="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-12">
      <p v-if="eyebrow" class="eyebrow flex items-center gap-3 md:col-span-3 md:pt-5">
        <span class="size-1.5 rounded-full bg-accent" aria-hidden="true" />
        {{ eyebrow }}
      </p>

      <div :class="eyebrow ? 'md:col-span-9' : 'md:col-span-12'">
        <!-- 不套 overflow-hidden：会裁掉中文下沉笔画，
             入场遮罩由 SplitText 的 .split-line 负责 -->
        <MotionSplitHeading :text="title" as="h1" class="text-display" />

        <div
          v-if="description || meta"
          class="mt-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-4"
        >
          <p v-if="description" class="max-w-xl text-lg leading-relaxed text-muted">
            {{ description }}
          </p>
          <p v-if="meta" class="eyebrow shrink-0">{{ meta }}</p>
        </div>
      </div>
    </div>

    <div class="mt-12 h-px bg-[var(--line-strong)] md:mt-16" aria-hidden="true" />
  </header>
</template>
