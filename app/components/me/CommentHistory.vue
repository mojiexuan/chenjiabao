<script setup lang="ts">
type MyComment = {
  id: number
  content: string
  status: 'pending' | 'approved' | 'spam'
  createdAt: string
  postSlug: string
  postTitle: string
  postStatus: 'draft' | 'published'
}

const page = ref(1)

const { data, status } = await useFetch<{
  items: MyComment[]
  page: number
  totalPages: number
  total: number
}>('/api/me/comments', {
  key: 'me-comments',
  query: { page },
})

const STATUS_STYLE: Record<MyComment['status'], { label: string; cls: string }> = {
  approved: { label: '已显示', cls: 'status-ok' },
  pending: { label: '待审核', cls: 'status-wait' },
  spam: { label: '未通过', cls: 'status-bad' },
}

</script>

<template>
  <div>
    <div
      v-if="status === 'pending' && !data"
      class="ledger-empty"
      aria-busy="true"
    >
      加载中…
    </div>

    <SharedEmptyState
      v-else-if="!data?.items.length"
      icon="lucide:message-square-dashed"
      title="还没有评论"
      description="在任意文章下留言后，这里会显示你的评论记录。"
    />

    <template v-else>
      <p class="eyebrow mb-4">共 {{ pad2(data.total) }} 条</p>

      <ul class="ledger">
        <li v-for="c in data.items" :key="c.id" class="py-6">
          <div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <NuxtLink
              :to="`/posts/${c.postSlug}#comments`"
              class="min-w-0 flex-1 truncate font-serif text-lg transition-colors hover:text-accent"
            >
              {{ c.postTitle }}
            </NuxtLink>
            <span
              :class="['status', STATUS_STYLE[c.status].cls]"
            >
              {{ STATUS_STYLE[c.status].label }}
            </span>
          </div>

          <p class="selectable max-w-[42rem] whitespace-pre-wrap text-[15px] leading-[1.85] text-muted">{{ c.content }}</p>

          <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-faint">
            <time class="font-mono">{{ formatDate(c.createdAt, 'yyyy-MM-dd HH:mm') }}</time>
            <span v-if="c.postStatus === 'draft'" class="status status-wait !font-sans !tracking-normal">
              这篇文章已转为草稿，评论暂时看不到
            </span>
          </div>
        </li>
      </ul>

      <!-- 用内联翻页而不是 SharedAppPagination：后者是链接式的，
           会改 URL 把页面上的页签状态重置掉 -->
      <nav
        v-if="data.totalPages > 1"
        aria-label="评论翻页"
        class="mt-10 flex items-center justify-between gap-4 border-t border-hairline pt-5"
      >
        <button
          type="button"
          :disabled="page <= 1"
          class="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-muted transition-colors hover:text-body disabled:pointer-events-none disabled:opacity-30"
          @click="page = Math.max(1, page - 1)"
        >
          <Icon name="lucide:arrow-left" class="size-4" />
          上一页
        </button>

        <span class="font-mono text-xs text-faint tabular-nums">
          {{ pad2(data.page) }} / {{ pad2(data.totalPages) }}
        </span>

        <button
          type="button"
          :disabled="page >= data.totalPages"
          class="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-muted transition-colors hover:text-body disabled:pointer-events-none disabled:opacity-30"
          @click="page = Math.min(data.totalPages, page + 1)"
        >
          下一页
          <Icon name="lucide:arrow-right" class="size-4" />
        </button>
      </nav>
    </template>
  </div>
</template>
