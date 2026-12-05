<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '写文章 · 管理后台' })

const { data: categories } = useFetch('/api/admin/categories', {
  key: 'admin-categories',
  default: () => [],
})
</script>

<template>
  <AdminPostForm :categories="categories" />
</template>
