<script setup lang="ts">
import { taxonomyApi } from '~/api/taxonomy'
import type { AdminCategoryRow } from '#shared/types/taxonomy'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '写文章 · 管理后台' })

const { data: categories } = useFetch<AdminCategoryRow[]>(taxonomyApi.categories.path, {
  key: 'admin-categories',
  default: () => [],
})
</script>

<template>
  <AdminPostForm :categories="categories" />
</template>
