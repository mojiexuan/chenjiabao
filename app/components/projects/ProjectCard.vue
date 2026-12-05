<script setup lang="ts">
/**
 * 外部项目卡片。和 SharedPostCard 同一套语言：图在上、字在下，没有框。
 *
 * 和文章卡的区别只有两处：
 * - 点了是跳出站，所以箭头常驻右上角（文章卡的箭头悬停才出现），读者不点也知道这是外链；
 * - 可能有第二个入口「源码」。<a> 不能嵌套，所以主链接用 after 伪元素铺满整卡，
 *   源码链接抬到 z-10 压在上面。
 */
const props = withDefaults(
  defineProps<{
    project: {
      id: number
      name: string
      description: string | null
      url: string
      repoUrl: string | null
      coverImage: string | null
      techStack: string | null
      year: number | null
    }
    priority?: boolean
  }>(),
  { priority: false },
)

const stack = computed(() => props.project.techStack?.split(', ').filter(Boolean) ?? [])

/** 卡片上只露域名，完整地址交给浏览器状态栏 */
const host = computed(() => {
  try {
    return new URL(props.project.url).host.replace(/^www\./, '')
  } catch {
    return props.project.url
  }
})

const glyph = computed(() => Array.from(props.project.name.trim())[0] ?? '·')
</script>

<template>
  <article class="group relative flex h-full flex-col">
    <div
      :class="[
        'relative overflow-hidden rounded-[var(--radius-media)] bg-subtle',
        CARD_COVER_ASPECT,
      ]"
    >
      <NuxtImg
        v-if="project.coverImage"
        :src="project.coverImage"
        :alt="project.name"
        :loading="priority ? 'eager' : 'lazy'"
        decoding="async"
        sizes="100vw md:50vw lg:33vw"
        class="size-full object-cover transition-transform duration-[1200ms] ease-[var(--ease-out-expo)] group-hover:scale-[1.035]"
      />
      <!-- 没封面时同文章卡的字面封面，左侧色条换成朱砂（项目没有分类色） -->
      <div
        v-else
        class="texture-grain absolute inset-0 grid place-items-center overflow-hidden"
        aria-hidden="true"
      >
        <span
          class="font-serif text-[clamp(5.5rem,12vw,9rem)] leading-none text-[var(--fg)] opacity-[0.86] transition-transform duration-[1200ms] ease-[var(--ease-out-expo)] group-hover:scale-[1.06]"
        >
          {{ glyph }}
        </span>
        <span class="absolute inset-y-0 left-0 w-1 bg-[var(--accent)]" />
      </div>

      <span
        class="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-[var(--bg)] text-body transition-[background-color,color] duration-300 group-hover:bg-[var(--fg)] group-hover:text-[var(--bg)]"
        aria-hidden="true"
      >
        <Icon
          name="lucide:arrow-up-right"
          class="size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-45"
        />
      </span>
    </div>

    <div class="flex flex-1 flex-col pt-5">
      <p class="eyebrow flex flex-wrap items-center gap-x-4 gap-y-1">
        <span v-if="project.year" class="tabular-nums">{{ project.year }}</span>
        <span :class="project.year && 'meta-sep'">{{ host }}</span>
      </p>

      <h3 class="mt-3 truncate font-serif text-[1.375rem] leading-snug">
        <a
          :href="project.url"
          target="_blank"
          rel="noopener noreferrer"
          class="after:absolute after:inset-0 after:content-['']"
        >
          <span class="link-line">{{ project.name }}</span>
          <span class="sr-only">（在新标签页打开）</span>
        </a>
      </h3>

      <!-- 摘要固定两行高，和文章卡一致；没有摘要也占住两行，卡片底边才齐 -->
      <p class="mt-3 line-clamp-2 min-h-[2lh] text-[15px] leading-relaxed text-muted">
        {{ project.description }}
      </p>

      <!--
        底部信息固定在卡片最下方（mt-auto）。即使一个项目既没有技术栈也没有源码，
        这一行也保留高度，保证同一排卡片等高。
      -->
      <div class="mt-auto flex min-h-5 items-center justify-between gap-x-6 pt-4">
        <p v-if="stack.length" class="min-w-0 truncate font-mono text-xs text-faint">
          <span class="sr-only">技术栈：</span>{{ stack.join(' / ') }}
        </p>
        <a
          v-if="project.repoUrl"
          :href="project.repoUrl"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="`${project.name} 的源码（在新标签页打开）`"
          class="relative z-10 ml-auto inline-flex shrink-0 items-center gap-1.5 text-xs text-muted transition-colors hover:text-body"
        >
          <!-- 不用 link-line：它会跟着 .group:hover 一起画线，看起来像整卡都指向源码 -->
          <Icon name="lucide:code-xml" class="size-3.5" />
          源码
        </a>
      </div>
    </div>
  </article>
</template>
