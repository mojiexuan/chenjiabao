<script setup lang="ts">
import { postsApi } from '~/api/posts'
import { taxonomyApi, type TaxonomyPayload } from '~/api/taxonomy'
import type { Paginated } from '#shared/types/api'
import type { PostListItem } from '#shared/types/post'

const route = useRoute()

const page = computed(() => Number(route.query.page ?? 1) || 1)
const q = computed(() => (route.query.q as string) || undefined)

const posts = await useFetch<Paginated<PostListItem>>(postsApi.path, {
  query: { page, q },
  key: () => `posts:${page.value}:${q.value ?? ''}`,
})
const { data } = usePageData(posts)

const { data: taxonomy } = await useFetch<TaxonomyPayload>(taxonomyApi.path, { key: 'taxonomy' })

useSiteSeo(() => ({
  title: q.value ? `搜索「${q.value}」` : '文章',
  description: '技术笔记、项目复盘和一些零散的想法。',
  path: '/posts',
  page: page.value,
  // 搜索结果是无限组合的薄页面，收录了只会稀释站点质量
  noindex: !!q.value,
}))
</script>

<template>
  <div>
    <SharedPageHeader
      eyebrow="Writing"
      title="文章"
      description="技术笔记、项目复盘，以及一些还没想透的念头。"
      :meta="data ? `共 ${data.total} 篇` : undefined"
    />

    <div class="container-page pt-10">
      <PostsPostFilters :categories="taxonomy?.categories ?? []" />

      <p v-if="q" class="eyebrow -mt-8 mb-10">
        「{{ q }}」· 找到 <span class="text-accent">{{ data?.total ?? 0 }}</span> 篇
      </p>

      <SharedEmptyState
        v-if="!data?.items.length"
        title="没有找到文章"
        :description="q ? '换个关键词试试？' : '第一篇还在酝酿中。'"
      />
      <MotionReveal
        v-else
        selector="[data-card]"
        :stagger="0.08"
        class="grid grid-cols-1 gap-x-8 gap-y-16 md:grid-cols-2 lg:grid-cols-3 lg:gap-x-10"
      >
        <div v-for="(post, i) in data.items" :key="post.id" data-card class="gsap-reveal">
          <SharedPostCard :post="post" :priority="i < 3" />
        </div>
      </MotionReveal>

      <SharedAppPagination
        :page="page"
        :total-pages="data?.totalPages ?? 1"
        base-path="/posts"
        :query="{ q }"
      />
    </div>
  </div>
</template>
