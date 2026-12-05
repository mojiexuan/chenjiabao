<script setup lang="ts">
type Category = { slug: string; name: string; color: string } | null

const props = withDefaults(
  defineProps<{
    post: {
      id: number
      slug: string
      title: string
      excerpt: string | null
      coverImage: string | null
      publishedAt: string | Date | null
      views: number
      readingTime: number
      category?: Category
    }
    priority?: boolean
    compact?: boolean
    /** 大号：首页精选第一篇用，标题字号上一级 */
    large?: boolean
  }>(),
  { priority: false, compact: false, large: false },
)

const isoDate = computed(() => {
  const d = props.post.publishedAt
  if (!d) return undefined
  return typeof d === 'string' ? d : d.toISOString()
})

/** 无封面时的字面封面：取标题第一个字做大字 */
const glyph = computed(() => Array.from(props.post.title.trim())[0] ?? '·')
</script>

<template>
  <!--
    卡片不加边框盒子：图在上、字在下，靠留白和对齐成组 —— 像杂志版面，而不是后台列表。
    交互反馈只有三处：封面轻微放大、标题下划线从左画出、右上角箭头转正。
  -->
  <article class="group relative flex h-full flex-col">
    <NuxtLink :to="`/posts/${post.slug}`" class="flex h-full flex-1 flex-col">
      <!--
        卡片封面统一 4:3（CARD_COVER_ASPECT）。首页、列表、分类、标签页都用这个组件，
        所以改一处全站一致。compact 变体（相关文章）不显示封面，要的是密度。
      -->
      <div
        v-if="!compact"
        :class="[
          'relative overflow-hidden rounded-[var(--radius-media)] bg-subtle',
          CARD_COVER_ASPECT,
        ]"
      >
        <NuxtImg
          v-if="post.coverImage"
          :src="post.coverImage"
          :alt="post.title"
          :loading="priority ? 'eager' : 'lazy'"
          :fetchpriority="priority ? 'high' : 'auto'"
          decoding="async"
          sizes="100vw md:50vw lg:33vw"
          class="size-full object-cover transition-transform duration-[1200ms] ease-[var(--ease-out-expo)] group-hover:scale-[1.035]"
        />
        <!--
          没封面不留一块空白，而是做一张「字面封面」：标题首字放大成版心，
          分类色做左侧细边。网格因此高度一致，不会参差。
        -->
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
          <span
            class="absolute inset-y-0 left-0 w-1"
            :style="{ backgroundColor: post.category?.color ?? 'var(--accent)' }"
          />
        </div>

        <span
          class="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-[var(--bg)] text-body opacity-0 transition-opacity duration-500 group-hover:opacity-100"
          aria-hidden="true"
        >
          <Icon
            name="lucide:arrow-up-right"
            class="size-4 rotate-45 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-0"
          />
        </span>
      </div>

      <div :class="['flex flex-1 flex-col', compact ? 'border-t border-hairline pt-5' : 'pt-5']">
        <div class="eyebrow flex flex-wrap items-center gap-x-3 gap-y-1">
          <span v-if="post.category" class="inline-flex items-center gap-1.5 text-body">
            <span class="size-1.5 rounded-full" :style="{ backgroundColor: post.category.color }" />
            {{ post.category.name }}
          </span>
          <time :datetime="isoDate">{{ formatDate(post.publishedAt, DATE_DOT) }}</time>
          <span>{{ Math.max(1, post.readingTime) }} 分钟</span>
        </div>

        <h3
          :class="[
            'mt-3 truncate font-serif leading-snug',
            large ? 'text-[1.75rem] md:text-[2.125rem]' : compact ? 'text-xl' : 'text-[1.375rem]',
          ]"
        >
          <span class="link-line">{{ post.title }}</span>
        </h3>

        <!-- 摘要固定两行高：不够两行也留空，同一排卡片的底边才能对齐 -->
        <p
          :class="[
            'mt-3 line-clamp-2 min-h-[2lh] leading-relaxed text-muted',
            large ? 'max-w-xl text-base' : 'text-[15px]',
          ]"
        >
          {{ post.excerpt }}
        </p>
      </div>
    </NuxtLink>
  </article>
</template>
