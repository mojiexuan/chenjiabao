<script setup lang="ts">
import { postsApi, type PostDetailResponse } from '~/api/posts'

const route = useRoute()
const settings = useSettings()
const siteUrl = useSiteUrl()
const authorName = computed(() => settings.value.authorName || settings.value.siteName)
const slug = computed(() => route.params.slug as string)

const { data, refresh } = await useFetch<PostDetailResponse>(
  () => postsApi.detailPath(slug.value),
  { key: () => `post:${slug.value}` },
)

if (!data.value) {
  throw createError({ statusCode: 404, statusMessage: '文章不存在', fatal: true })
}

const post = computed(() => data.value!.post)

/** 正文容器：代码块复制按钮挂在这上面 */
const proseEl = ref<HTMLElement | null>(null)
useCodeCopy(proseEl)

/*
 * 顶部栏上下文切换：以头部那个「返回文章列表」为哨兵，
 * 它被页头遮住时，页头切换成返回按钮 + 文章标题。
 */
const backLinkEl = ref<HTMLElement | null>(null)
useHeaderContextOn(backLinkEl, () => ({
  backTo: '/posts',
  backLabel: '返回文章列表',
  title: post.value.title,
}))

useSiteSeo(() => ({
  title: post.value.seoTitle || post.value.title,
  description: post.value.seoDescription || post.value.excerpt,
  path: `/posts/${post.value.slug}`,
  image: post.value.ogImage || post.value.coverImage,
  // 没有自设 OG 图也没封面时，用标题实时生成一张
  ogPath: `/og/posts/${post.value.slug}.png`,
  type: 'article' as const,
  publishedAt: post.value.publishedAt,
  modifiedAt: post.value.updatedAt,
}))

useJsonLd(() => ({
  '@context': 'https://schema.org',
  '@type': 'BlogPosting',
  headline: post.value.title,
  description: post.value.seoDescription || post.value.excerpt || undefined,
  // 结构化数据里的图必须是绝对地址；没有图就用动态生成的分享图，富结果要求必须有 image
  image: absoluteUrl(
    post.value.ogImage || post.value.coverImage || `/og/posts/${post.value.slug}.png`,
    siteUrl.value,
  ),
  datePublished: post.value.publishedAt,
  dateModified: post.value.updatedAt,
  author: {
    '@type': 'Person',
    name: authorName.value,
    url: `${siteUrl.value}/about`,
  },
  publisher: {
    '@type': 'Organization',
    name: settings.value.siteName,
    logo: {
      '@type': 'ImageObject',
      url: `${siteUrl.value}/favicon.ico`,
    },
  },
  isPartOf: {
    '@type': 'WebSite',
    name: settings.value.siteName,
    url: siteUrl.value,
  },
  inLanguage: 'zh-CN',
  mainEntityOfPage: `${siteUrl.value}/posts/${post.value.slug}`,
  articleSection: post.value.category?.name,
  keywords: post.value.tags.map((t) => t.name).join(', ') || undefined,
}))

useJsonLd(() => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: '首页', item: siteUrl.value },
    { '@type': 'ListItem', position: 2, name: '文章', item: `${siteUrl.value}/posts` },
    ...(post.value.category
      ? [
          {
            '@type': 'ListItem',
            position: 3,
            name: post.value.category.name,
            item: `${siteUrl.value}/categories/${post.value.category.slug}`,
          },
        ]
      : []),
    { '@type': 'ListItem', position: post.value.category ? 4 : 3, name: post.value.title },
  ],
}))

/** 更新时间比发布时间晚一天以上才值得单独标出来 */
const showUpdated = computed(() => {
  if (!post.value.publishedAt) return false
  const diff = new Date(post.value.updatedAt).getTime() - new Date(post.value.publishedAt).getTime()
  return diff > 24 * 60 * 60_000
})
</script>

<template>
  <div v-if="data">
    <MotionReadingProgress />

    <article>
      <!--
        头部：封面作为通栏背景（PostHero 内部做模糊压暗），
        文字用 container-reading，和下方正文同一条列宽基准。
        原来那块「正文上方的独立封面图」已去掉 —— 封面现在就是这里的背景。
      -->
      <PostsPostHero :covers="post.covers" :title="post.title" :excerpt="post.excerpt">
        <template #breadcrumb>
          <!-- ref 放外层 span，不放组件本身 —— 组件 ref 的 $el 在 mount 时可能还没就绪 -->
          <span ref="backLinkEl">
            <NuxtLink
              to="/posts"
              :class="[
                'group mb-10 inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] transition-colors',
                post.covers.length ? 'text-white/70 hover:text-white' : 'text-faint hover:text-body',
              ]"
            >
              <Icon
                name="lucide:arrow-left"
                class="size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-x-1"
              />
              文章 / Writing
            </NuxtLink>
          </span>
        </template>

        <!--
          元信息统一用眉标：分类 · 日期 · 时长 · 阅读数，中间用细竖线分隔。
          有封面时整体转白（父级已设 text-white），这里只控制透明度。
        -->
        <template #meta>
          <div
            :class="[
              'eyebrow flex flex-wrap items-center gap-x-4 gap-y-2',
              post.covers.length && '!text-white/75',
            ]"
          >
            <NuxtLink
              v-if="post.category"
              :to="`/categories/${post.category.slug}`"
              :class="[
                'inline-flex items-center gap-2 transition-opacity hover:opacity-70',
                post.covers.length ? 'text-white' : 'text-body',
              ]"
            >
              <span
                class="size-1.5 rounded-full"
                :style="{ backgroundColor: post.category.color }"
                aria-hidden="true"
              />
              {{ post.category.name }}
            </NuxtLink>
            <!-- 分隔线和后一项绑在一起：折行时不会出现行首孤零零的一条竖线 -->
            <time :datetime="post.publishedAt ?? undefined" class="meta-sep">
              {{ formatDate(post.publishedAt, DATE_DOT) }}
            </time>
            <!-- 老数据里可能存着 0，兜底成 1，别显示「0 分钟」 -->
            <span class="meta-sep">{{ Math.max(1, post.readingTime) }} 分钟</span>
            <span class="meta-sep">{{ post.views.toLocaleString('zh-CN') }} 次阅读</span>
          </div>
        </template>

        <template #footer>
          <p
            v-if="showUpdated"
            :class="['eyebrow mt-6', post.covers.length && '!text-white/60']"
          >
            修订于 {{ formatDate(post.updatedAt, DATE_DOT) }}
          </p>
        </template>
      </PostsPostHero>

      <!--
        正文 + 侧栏目录。用 container-reading（与头部同一容器），
        正文列 prose-column 左对齐、不再二次居中 —— 这样正文左边缘和头部标题严格对齐。
      -->
      <div class="container-reading py-14 md:py-20">
        <div class="flex gap-10 xl:gap-20">
          <div class="min-w-0 flex-1">
            <!-- eslint-disable-next-line vue/no-v-html -- 服务端 unified 管线渲染 -->
            <div ref="proseEl" class="prose prose-column selectable" v-html="data.html" />

            <div class="prose-column mt-20 space-y-12">
              <!-- 文末：「完」字收尾，标签和分享同一行 -->
              <div class="flex flex-col gap-6">
                <p class="flex items-center gap-4 text-faint" aria-hidden="true">
                  <span class="h-px flex-1 bg-hairline" />
                  <span class="font-serif text-sm tracking-[0.4em]">完</span>
                  <span class="h-px flex-1 bg-hairline" />
                </p>
                <div class="flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
                  <ul v-if="post.tags.length" class="flex flex-wrap gap-1.5" aria-label="标签">
                    <li v-for="t in post.tags" :key="t.slug">
                      <NuxtLink
                        :to="`/tags/${t.slug}`"
                        class="capsule capsule--xs bg-subtle text-[13px] text-muted transition-colors hover:bg-[var(--fg)] hover:text-[var(--bg)]"
                      >
                        <span class="mr-0.5 opacity-50">#</span>{{ t.name }}
                      </NuxtLink>
                    </li>
                  </ul>
                  <div class="flex flex-wrap items-center gap-6">
                    <PostsPostCopy :slug="post.slug" />
                    <PostsPostShare :title="post.title" :path="`/posts/${post.slug}`" />
                  </div>
                </div>
              </div>

              <PostsPostAuthorCard />

              <!-- 上下篇：两栏对开，中间一条竖线，像书的左右页 -->
              <nav
                v-if="data.adjacent.prev || data.adjacent.next"
                aria-label="上下篇"
                class="grid grid-cols-1 border-b border-hairline sm:grid-cols-2"
              >
                <NuxtLink
                  v-if="data.adjacent.prev"
                  :to="`/posts/${data.adjacent.prev.slug}`"
                  class="group py-6 sm:pr-8"
                >
                  <p class="eyebrow inline-flex items-center gap-2">
                    <Icon
                      name="lucide:arrow-left"
                      class="size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-x-1"
                    />
                    上一篇
                  </p>
                  <p class="mt-3 line-clamp-2 font-serif text-lg leading-snug">
                    <span class="link-line">{{ data.adjacent.prev.title }}</span>
                  </p>
                </NuxtLink>
                <NuxtLink
                  v-if="data.adjacent.next"
                  :to="`/posts/${data.adjacent.next.slug}`"
                  class="group py-6 text-right max-sm:border-t max-sm:border-[var(--line)] sm:col-start-2 sm:border-l sm:border-[var(--line)] sm:pl-8"
                >
                  <p class="eyebrow inline-flex items-center gap-2">
                    下一篇
                    <Icon
                      name="lucide:arrow-right"
                      class="size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
                    />
                  </p>
                  <p class="mt-3 line-clamp-2 font-serif text-lg leading-snug">
                    <span class="link-line">{{ data.adjacent.next.title }}</span>
                  </p>
                </NuxtLink>
              </nav>

              <CommentsCommentList
                :post-id="post.id"
                :slug="post.slug"
                :initial="data.comments.items"
                :total-roots="data.comments.totalRoots"
                :total="data.comments.total"
                :per-page="data.comments.perPage"
                @submitted="refresh()"
              />
            </div>
          </div>

          <!-- 桌面端侧栏目录 -->
          <aside class="hidden w-56 shrink-0 xl:block">
            <PostsPostToc :items="data.toc" />
          </aside>
        </div>
      </div>

      <!-- ---------- 相关文章 ---------- -->
      <section v-if="data.related.length" class="container-page pt-16 md:pt-24">
        <SharedSectionHeading eyebrow="Related" title="接着读" />
        <div class="grid grid-cols-1 gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          <SharedPostCard v-for="r in data.related" :key="r.id" :post="r" compact />
        </div>
      </section>
    </article>

    <!-- 移动端目录抽屉 + 回到顶部 -->
    <PostsPostTocDrawer :items="data.toc" />
    <SharedBackToTop />
  </div>
</template>
