<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '评论管理 · 管理后台' })

const route = useRoute()
const router = useRouter()
const toast = useToast()

const LIMIT = 30
type Status = 'pending' | 'approved' | 'spam'

// 默认落在待审核:进这页九成是来处理待审的
const status = ref<Status | undefined>(
  (['pending', 'approved', 'spam'] as const).find((s) => s === route.query.status) ?? 'pending',
)
const search = ref(typeof route.query.search === 'string' ? route.query.search : '')
const page = ref(Number(route.query.page) || 1)

const { data, refresh, status: fetchStatus, error } = useFetch('/api/admin/comments', {
  query: { status, search, page, limit: LIMIT },
  key: 'admin-comments',
})

// 不传 default:空数组会把元素类型推成 never，后面 map 的回调参数就成了 any
const items = computed(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)

// 各状态计数走仪表盘接口,省得为了角标再拉一次全表
const { data: stats } = useFetch('/api/admin/dashboard', {
  key: 'admin-dashboard',
  server: false,
})

const TABS = [
  { key: 'pending' as const, label: '待审核' },
  { key: 'approved' as const, label: '已通过' },
  { key: 'spam' as const, label: '垃圾' },
  { key: undefined, label: '全部' },
]

function countFor(key: Status | undefined) {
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

function setStatusFilter(key: Status | undefined) {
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
    const { affected } = await $fetch('/api/admin/bulk/comments', {
      method: 'POST',
      body: { ids: selected.value, action },
    })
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

async function setStatus(id: number, next: Status) {
  try {
    await $fetch(`/api/admin/comments/${id}`, { method: 'PATCH', body: { status: next } })
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '操作失败'))
  }
}

async function remove(id: number) {
  try {
    await $fetch(`/api/admin/comments/${id}`, { method: 'DELETE' })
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
    await $fetch('/api/admin/comments/reply', {
      method: 'POST',
      body: { postId, parentId, content: replyText.value },
    })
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

const STATUS_CLASS = { pending: 'status-wait', approved: 'status-ok', spam: 'status-bad' } as const

const STATUS_LABELS = { pending: '待审核', approved: '已通过', spam: '垃圾' } as const
</script>

<template>
  <div>
    <AdminPageTitle title="评论管理" description="审核通过后评论才会在前台显示" />

    <div class="mb-8 flex flex-wrap items-center gap-x-6 gap-y-4">
      <div class="flex flex-wrap gap-1">
        <button
          v-for="t in TABS"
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
        <li
          v-for="c in items"
          :key="c.id"
          :class="['px-2 py-6 transition-colors md:px-3', selected.includes(c.id) && 'bg-subtle']"
        >
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="flex min-w-0 gap-3">
              <input
                type="checkbox"
                :checked="selected.includes(c.id)"
                :aria-label="`选择 ${c.authorName} 的评论`"
                class="mt-1 size-4 shrink-0"
                @change="toggle(c.id)"
              />
              <div class="min-w-0">
                <p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <span class="font-medium">{{ c.authorName }}</span>
                  <span v-if="c.isAuthor" class="eyebrow !text-accent">作者</span>
                  <span :class="['status', STATUS_CLASS[c.status]]">
                    {{ STATUS_LABELS[c.status] }}
                  </span>
                </p>
                <p class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-faint">
                  <span class="font-mono">{{ c.authorEmail }}</span>
                  <time class="meta-sep font-mono">{{ formatDate(c.createdAt, 'yyyy-MM-dd HH:mm') }}</time>
                  <a
                    v-if="c.postSlug"
                    :href="`/posts/${c.postSlug}#comments`"
                    target="_blank"
                    rel="noopener"
                    class="meta-sep"
                  >
                    <span class="link-line hover:text-body">{{ c.postTitle }}</span>
                  </a>
                </p>
              </div>
            </div>

            <div class="flex shrink-0 items-center gap-1">
              <UiAppButton
                v-if="c.status !== 'approved'"
                size="sm"
                variant="secondary"
                @click="setStatus(c.id, 'approved')"
              >
                <Icon name="lucide:check" class="size-3.5" />
                通过
              </UiAppButton>
              <UiAppButton
                v-if="c.status !== 'spam'"
                size="sm"
                variant="ghost"
                @click="setStatus(c.id, 'spam')"
              >
                标记垃圾
              </UiAppButton>
              <UiAppButton size="sm" variant="ghost" @click="toggleReply(c.id)">
                <Icon name="lucide:reply" class="size-3.5" />
                回复
              </UiAppButton>
              <AdminDeleteButton icon-only @confirm="remove(c.id)" />
            </div>
          </div>

          <p class="selectable mt-4 max-w-[42rem] whitespace-pre-wrap pl-7 text-[15px] leading-[1.85] text-muted">
            {{ c.content }}
          </p>

          <div v-if="replyingId === c.id" class="mt-5 flex items-end gap-3 pl-7">
            <textarea
              v-model="replyText"
              rows="2"
              maxlength="2000"
              placeholder="以作者身份回复，免审核直接显示"
              class="field flex-1"
            />
            <UiAppButton :disabled="pending || !replyText.trim()" @click="sendReply(c.postId, c.id)">
              <Icon name="lucide:send" class="size-4" />
              发送
            </UiAppButton>
          </div>
        </li>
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
