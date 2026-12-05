<script setup lang="ts">
import { postsApi } from '~/api/posts'
import type { AdminPostRow } from '#shared/types/post'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '文章管理 · 管理后台' })

const route = useRoute()
const router = useRouter()
const toast = useToast()

const LIMIT = 20
const status = computed(() => {
  const s = route.query.status
  return s === 'draft' || s === 'published' ? s : undefined
})
const search = ref(typeof route.query.search === 'string' ? route.query.search : '')
const page = ref(Number(route.query.page) || 1)

// 不 await：后台是 ssr:false，await 会让整页白屏等接口，改成骨架屏先出结构
const { data, refresh, status: fetchStatus, error } = useFetch<{
  items: AdminPostRow[]
  total: number
}>(postsApi.admin.path, {
  query: { status, search, page, limit: LIMIT },
  key: 'admin-posts',
})

const items = computed(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)
const pending = computed(() => fetchStatus.value === 'pending')

const TABS = [
  { key: undefined, label: '全部' },
  { key: 'published', label: '已发布' },
  { key: 'draft', label: '草稿' },
]

function syncUrl() {
  router.replace({
    query: {
      ...(status.value ? { status: status.value } : {}),
      ...(search.value ? { search: search.value } : {}),
      ...(page.value > 1 ? { page: page.value } : {}),
    },
  })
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

// 换筛选页签时回第一页并清空选择
watch(status, () => {
  page.value = 1
  selected.value = []
})

/* ------------------------------ 批量选择 ------------------------------ */

const selected = ref<number[]>([])

const allChecked = computed(
  () => items.value.length > 0 && selected.value.length === items.value.length,
)

function toggleAll() {
  selected.value = allChecked.value ? [] : items.value.map((p) => p.id)
}

function toggle(id: number) {
  const i = selected.value.indexOf(id)
  if (i === -1) selected.value.push(id)
  else selected.value.splice(i, 1)
}

async function batch(action: 'delete' | 'publish' | 'draft' | 'feature' | 'unfeature') {
  if (!selected.value.length) return
  try {
    const { affected } = await postsApi.admin.bulk(selected.value, action)
    toast.success(`已处理 ${affected} 篇`)
    selected.value = []
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '批量操作失败'))
  }
}

/* ------------------------------ 单条操作 ------------------------------ */

async function toggleField(id: number, field: 'status' | 'featured') {
  try {
    await postsApi.admin.toggle(id, field)
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '操作失败'))
  }
}

async function remove(id: number) {
  try {
    await postsApi.admin.remove(id)
    toast.success('已删除')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}
</script>

<template>
  <div>
    <AdminPageTitle title="文章管理" :description="pending && !total ? '加载中…' : `共 ${total} 篇`">
      <template #action>
        <UiAppButton to="/admin/posts/new">
          <Icon name="lucide:pen-line" class="size-4" />
          写文章
        </UiAppButton>
      </template>
    </AdminPageTitle>

    <div class="mb-8 flex flex-wrap items-center gap-x-6 gap-y-4">
      <div class="flex flex-wrap gap-1">
        <NuxtLink
          v-for="t in TABS"
          :key="t.label"
          :to="t.key ? `/admin/posts?status=${t.key}` : '/admin/posts'"
          class="chip"
          :aria-current="status === t.key ? 'page' : undefined"
        >
          {{ t.label }}
        </NuxtLink>
      </div>

      <div class="w-full sm:ml-auto sm:max-w-xs">
        <AdminSearchInput
          v-model="search"
          placeholder="搜索标题或 slug…"
          instant
          @search="onSearch"
        />
      </div>
    </div>

    <AdminDataShell
      :pending="pending"
      :error="error"
      :empty="!items.length"
      empty-icon="lucide:file-text"
      :empty-text="search ? '没有匹配的文章' : '还没有文章'"
      @retry="refresh()"
    >
      <template #empty-action>
        <UiAppButton v-if="!search" to="/admin/posts/new" size="sm" class="mt-4">
          写第一篇
        </UiAppButton>
      </template>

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
        <AdminPostRow
          v-for="p in items"
          :key="p.id"
          :post="p"
          :selected="selected.includes(p.id)"
          @toggle-select="toggle(p.id)"
          @toggle-field="toggleField(p.id, $event)"
          @remove="remove(p.id)"
        />
      </ul>

      <AdminPagination :total="total" :page="page" :limit="LIMIT" @goto="goto" />
    </AdminDataShell>

    <AdminBulkBar
      :count="selected.length"
      noun="篇"
      @cancel="selected = []"
      @delete="batch('delete')"
    >
      <template #actions>
        <UiAppButton size="sm" variant="secondary" @click="batch('publish')">发布</UiAppButton>
        <UiAppButton size="sm" variant="secondary" @click="batch('draft')">转草稿</UiAppButton>
        <UiAppButton size="sm" variant="ghost" @click="batch('feature')">精选</UiAppButton>
      </template>
    </AdminBulkBar>
  </div>
</template>
