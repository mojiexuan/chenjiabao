<script setup lang="ts">
import type { AdminToolboxData } from '#shared/types/toolbox'

import { adminToolboxApi } from '~/api/admin/toolbox'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '工具箱 · 管理后台' })

const { data, refresh, status } = useFetch<AdminToolboxData>(adminToolboxApi.path, {
  key: 'admin-toolbox',
  default: () => ({ categories: [], tools: [] }),
})
</script>

<template>
  <div>
    <AdminPageTitle
      title="工具箱"
      description="关于页「在用的工具」的预览和编辑；空分类不会显示在前台"
    />

    <AdminSkeleton v-if="status === 'pending' && !data.categories.length" :rows="4" />

    <AdminToolboxEditor
      v-else
      :categories="data.categories"
      :tools="data.tools"
      @changed="refresh()"
    />
  </div>
</template>
