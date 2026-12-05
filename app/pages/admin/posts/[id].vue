<script setup lang="ts">
import { postsApi } from '~/api/posts'
import { taxonomyApi } from '~/api/taxonomy'
import type { AdminPostDetail } from '#shared/types/post'
import type { AdminCategoryRow } from '#shared/types/taxonomy'

definePageMeta({ layout: 'admin', middleware: 'admin' })

const route = useRoute()
const id = computed(() => route.params.id as string)

const [{ data: post }, { data: categories }] = await Promise.all([
  useFetch<AdminPostDetail>(() => postsApi.admin.detailPath(Number(id.value)), {
    key: () => `admin-post:${id.value}`,
  }),
  useFetch<AdminCategoryRow[]>(taxonomyApi.categories.path, {
    key: 'admin-categories',
    default: () => [],
  }),
])

if (!post.value) {
  throw createError({ statusCode: 404, statusMessage: '文章不存在', fatal: true })
}

useHead({ title: `编辑：${post.value.title} · 管理后台` })
// 面包屑尾节点显示文章标题，比「编辑」有信息量
useAdminCrumb(() => post.value?.title)
</script>

<template>
  <AdminPostForm v-if="post" :post="post" :categories="categories" />
</template>
