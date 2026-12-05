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
      description="关于页「在用的工具」的分类和条目，空分类不会显示在前台"
    />

    <AdminSkeleton v-if="status === 'pending' && !data.categories.length" :rows="4" />

    <template v-else>
      <AdminToolboxCategories
        :categories="data.categories"
        :tools="data.tools"
        @changed="refresh()"
      />
      <AdminToolboxTools
        :categories="data.categories"
        :tools="data.tools"
        @changed="refresh()"
      />
    </template>
  </div>
</template>
