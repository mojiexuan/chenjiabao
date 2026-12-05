<script setup lang="ts">
import type { CommentStatus } from '#shared/enums/comment'
import type { AdminCommentList } from '#shared/types/comment'

import { adminCommentsApi } from '~/api/admin/comments'
import { adminDashboardApi, type DashboardData } from '~/api/admin/dashboard'
import {
  COMMENT_TABS,
} from '#shared/constants/comments'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '评论管理 · 管理后台' })

const route = useRoute()
const router = useRouter()
const toast = useToast()

const LIMIT = 30

// 默认落在待审核:进这页九成是来处理待审的
const status = ref<CommentStatus | undefined>(
  (['pending', 'approved', 'spam'] as const).find((s) => s === route.query.status) ?? 'pending',
)
const search = ref(typeof route.query.search === 'string' ? route.query.search : '')
const page = ref(Number(route.query.page) || 1)

const { data, refresh, status: fetchStatus, error } = useFetch<AdminCommentList>(
  adminCommentsApi.path,
  {
    query: { status, search, page, limit: LIMIT },
    key: 'admin-comments',
  },
)

// 不传 default:空数组会把元素类型推成 never，后面 map 的回调参数就成了 any
const items = computed(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)

// 各状态计数走仪表盘接口,省得为了角标再拉一次全表
const { data: stats } = useFetch<DashboardData>(adminDashboardApi.path, {
  key: 'admin-dashboard',
  server: false,
})

function countFor(key: CommentStatus | undefined) {
  if (!stats.value) return undefined
  const c = stats.value.comments
  if (key === 'pending') return c.pending
  if (key === 'approved') return c.approved
  if (key === 'spam') return c.spam
  return c.pending + c.approved + c.spam
}

function syncUrl() {
  router.replace({
    query: {
      ...(status.value ? { status: status.value } : {}),
      ...(search.value ? { search: search.value } : {}),
      ...(page.value > 1 ? { page: page.value } : {}),
    },
  })
}

function setStatusFilter(key: CommentStatus | undefined) {
  status.value = key
  page.value = 1
  selected.value = []
  syncUrl()
}

function onSearch() {
  page.value = 1
  syncUrl()
}

function goto(p: number) {
  page.value = p
  syncUrl()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/* ------------------------------ 批量选择 ------------------------------ */

const selected = ref<number[]>([])

const allChecked = computed(
  () => items.value.length > 0 && selected.value.length === items.value.length,
)

function toggleAll() {
  selected.value = allChecked.value ? [] : items.value.map((c) => c.id)
}

function toggle(id: number) {
  const i = selected.value.indexOf(id)
  if (i === -1) selected.value.push(id)
  else selected.value.splice(i, 1)
}

async function batch(action: 'delete' | 'approve' | 'spam' | 'pending') {
  if (!selected.value.length) return
  try {
    const { affected } = await adminCommentsApi.bulk(selected.value, action)
    toast.success(`已处理 ${affected} 条`)
    selected.value = []
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '批量操作失败'))
  }
}

/* ------------------------------ 单条操作 ------------------------------ */

const replyingId = ref<number | null>(null)
const replyText = ref('')
const pending = ref(false)

async function setStatus(id: number, next: CommentStatus) {
  try {
    await adminCommentsApi.setStatus(id, next)
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '操作失败'))
  }
}

async function remove(id: number) {
  try {
    await adminCommentsApi.remove(id)
    toast.success('已删除')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}

function toggleReply(id: number) {
  replyingId.value = replyingId.value === id ? null : id
  replyText.value = ''
}

async function sendReply(postId: number, parentId: number) {
  if (!replyText.value.trim()) return
  pending.value = true
  try {
    await adminCommentsApi.reply({ postId, parentId, content: replyText.value })
    toast.success('回复已发布')
    replyingId.value = null
    replyText.value = ''
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '回复失败'))
  } finally {
    pending.value = false
  }
}

</script>

<template>
  <div>
    <AdminPageTitle title="评论管理" description="审核通过后评论才会在前台显示" />

    <div class="mb-8 flex flex-wrap items-center gap-x-6 gap-y-4">
      <div class="flex flex-wrap gap-1">
        <button
          v-for="t in COMMENT_TABS"
          :key="t.label"
          type="button"
          class="chip"
          :aria-current="status === t.key"
          @click="setStatusFilter(t.key)"
        >
          {{ t.label }}
          <sup v-if="countFor(t.key) !== undefined">{{ countFor(t.key) }}</sup>
        </button>
      </div>

      <div class="w-full sm:ml-auto sm:max-w-xs">
        <AdminSearchInput
          v-model="search"
          placeholder="搜索昵称、邮箱或内容…"
          instant
          @search="onSearch"
        />
      </div>
    </div>

    <AdminDataShell
      :pending="fetchStatus === 'pending'"
      :error="error"
      :empty="!items.length"
      empty-icon="lucide:message-square"
      :empty-text="search ? '没有匹配的评论' : '没有符合条件的评论'"
      :skeleton-rows="4"
      @retry="refresh()"
    >
      <label class="eyebrow mb-3 flex w-fit items-center gap-2.5 px-2 select-none md:px-3">
        <input
          type="checkbox"
          :checked="allChecked"
          class="size-4"
          @change="toggleAll"
        />
        全选本页
      </label>

      <ul class="ledger">
        <AdminCommentRow
          v-for="c in items"
          :key="c.id"
          v-model:reply-text="replyText"
          :comment="c"
          :selected="selected.includes(c.id)"
          :replying="replyingId === c.id"
          :pending="pending"
          @toggle="toggle(c.id)"
          @approve="setStatus(c.id, 'approved')"
          @spam="setStatus(c.id, 'spam')"
          @toggle-reply="toggleReply(c.id)"
          @remove="remove(c.id)"
          @send="sendReply(c.postId, c.id)"
        />
      </ul>

      <AdminPagination :total="total" :page="page" :limit="LIMIT" @goto="goto" />
    </AdminDataShell>

    <AdminBulkBar
      :count="selected.length"
      noun="条"
      @cancel="selected = []"
      @delete="batch('delete')"
    >
      <template #actions>
        <UiAppButton size="sm" variant="secondary" @click="batch('approve')">通过</UiAppButton>
        <UiAppButton size="sm" variant="ghost" @click="batch('spam')">标记垃圾</UiAppButton>
      </template>
    </AdminBulkBar>
  </div>
</template>
