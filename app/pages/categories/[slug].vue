<script setup lang="ts">
import { postsApi } from '~/api/posts'
import { taxonomyApi, type TaxonomyPayload } from '~/api/taxonomy'
import type { Paginated } from '#shared/types/api'
import type { PostListItem } from '#shared/types/post'

const route = useRoute()
const slug = computed(() => route.params.slug as string)
const page = computed(() => Number(route.query.page ?? 1) || 1)

const { data: taxonomy } = usePageData(
  await useFetch<TaxonomyPayload>(taxonomyApi.path, { key: 'taxonomy' }),
)

const category = computed(() =>
  taxonomy.value.categories.find((c) => c.slug === slug.value),
)

if (!category.value) {
  throw createError({ statusCode: 404, message: '分类不存在', fatal: true })
}

const posts = await useFetch<Paginated<PostListItem>>(postsApi.path, {
  query: { page, category: slug },
  key: () => `cat:${slug.value}:${page.value}`,
})
const { data } = usePageData(posts)

useSiteSeo(() => ({
  title: `${category.value!.name} · 分类`,
  description: category.value!.description || `「${category.value!.name}」分类下的全部文章。`,
  path: `/categories/${slug.value}`,
  page: page.value,
  noindex: (data.value?.total ?? 0) === 0,
}))
</script>

<template>
  <div>
    <SharedPageHeader
      eyebrow="Category"
      :title="category!.name"
      :description="category!.description || undefined"
      :meta="`共 ${data?.total ?? 0} 篇`"
    />

    <div class="container-page pt-10">
      <PostsPostFilters :categories="taxonomy?.categories ?? []" :active-slug="slug" />

      <SharedEmptyState v-if="!data?.items.length" title="这个分类下还没有文章" />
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
        :base-path="`/categories/${slug}`"
      />
    </div>
  </div>
</template>
