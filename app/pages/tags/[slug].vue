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
const tag = computed(() => taxonomy.value.tags.find((t) => t.slug === slug.value))

if (!tag.value) {
  throw createError({ statusCode: 404, message: '标签不存在', fatal: true })
}

const posts = await useFetch<Paginated<PostListItem>>(postsApi.path, {
  query: { page, tag: slug },
  key: () => `tag:${slug.value}:${page.value}`,
})
const { data } = usePageData(posts)

useSiteSeo(() => ({
  title: `#${tag.value!.name}`,
  description: `所有带「${tag.value!.name}」标签的文章。`,
  path: `/tags/${slug.value}`,
  page: page.value,
  noindex: (data.value?.total ?? 0) === 0,
}))
</script>

<template>
  <div>
    <SharedPageHeader
      eyebrow="Tag"
      :title="`#${tag!.name}`"
      :meta="`共 ${data?.total ?? 0} 篇`"
    />

    <div class="container-page pt-10">
      <!-- 标签云：和分类筛选条同一套选中语言（墨色实底），只是前面多一个 # -->
      <nav
        aria-label="全部标签"
        class="-mx-1 mb-14 flex flex-wrap gap-1.5 border-b border-hairline pb-6"
      >
        <NuxtLink
          v-for="t in taxonomy?.tags ?? []"
          :key="t.slug"
          :to="`/tags/${t.slug}`"
          :aria-current="t.slug === slug ? 'page' : undefined"
          :class="[
            'capsule capsule--sm text-sm transition-colors duration-300',
            t.slug === slug
              ? 'bg-[var(--fg)] text-[var(--bg)]'
              : 'text-muted hover:bg-subtle hover:text-body',
          ]"
        >
          <span class="mr-0.5 opacity-50">#</span>{{ t.name }}
          <sup class="ml-1 font-mono text-[10px] opacity-60">{{ t.postCount }}</sup>
        </NuxtLink>
      </nav>

      <SharedEmptyState v-if="!data?.items.length" title="这个标签下还没有文章" />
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
        :base-path="`/tags/${slug}`"
      />
    </div>
  </div>
</template>
