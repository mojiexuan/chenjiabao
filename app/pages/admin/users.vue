<script setup lang="ts">
import { adminUsersApi, type AdminUserList } from '~/api/admin/users'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '用户管理 · 管理后台' })

const route = useRoute()
const router = useRouter()
const toast = useToast()
const { user: me } = useAuth()

const LIMIT = 20
const search = ref(typeof route.query.search === 'string' ? route.query.search : '')
const page = ref(Number(route.query.page) || 1)

const { data, refresh, status, error } = useFetch<AdminUserList>(adminUsersApi.path, {
  query: { search, page, limit: LIMIT },
  key: 'admin-users',
})

const items = computed(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)

// 搜索词变了要回到第一页，否则第 3 页搜出 2 页结果会显示空
function onSearch() {
  page.value = 1
  syncUrl()
}

function goto(p: number) {
  page.value = p
  syncUrl()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function syncUrl() {
  router.replace({
    query: {
      ...(search.value ? { search: search.value } : {}),
      ...(page.value > 1 ? { page: page.value } : {}),
    },
  })
}

const editingId = ref<number | null>(null)
const editName = ref('')

function startEdit(id: number, name: string) {
  editingId.value = id
  editName.value = name
}

async function saveName(id: number) {
  const name = editName.value.trim()
  if (!name) return
  try {
    await adminUsersApi.rename(id, name)
    toast.success('已保存')
    editingId.value = null
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  }
}

async function remove(id: number) {
  try {
    await adminUsersApi.remove(id)
    toast.success('已删除')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}
</script>

<template>
  <div>
    <AdminPageTitle
      title="用户管理"
      :description="`共 ${total} 位注册用户`"
    />

    <div class="mb-8 max-w-xs">
      <AdminSearchInput
        v-model="search"
        placeholder="搜索昵称或邮箱…"
        instant
        @search="onSearch"
      />
    </div>

    <AdminDataShell
      :pending="status === 'pending'"
      :error="error"
      :empty="!items.length"
      empty-icon="lucide:users"
      :empty-text="search ? '没有匹配的用户' : '还没有注册用户'"
      @retry="refresh()"
    >
      <ul class="ledger">
      <li v-for="u in items" :key="u.id" class="flex items-center gap-3 px-2 py-4 md:gap-4 md:px-3">
        <SharedAvatar :name="u.name" :src="u.avatar" size="size-10" text-class="text-sm" />

        <div class="min-w-0 flex-1">
          <!-- 编辑态:只改昵称,邮箱是登录凭据不给改 -->
          <div v-if="editingId === u.id" class="flex flex-wrap items-center gap-2">
            <input
              v-model="editName"
              maxlength="100"
              class="field !h-8 min-w-0 flex-1 sm:max-w-xs"
              @keydown.enter="saveName(u.id)"
              @keydown.esc="editingId = null"
            />
            <div class="flex shrink-0 items-center gap-2 sm:ml-auto">
              <UiAppButton size="sm" @click="saveName(u.id)">保存</UiAppButton>
              <button
                type="button"
                class="link-line whitespace-nowrap text-xs text-muted hover:text-body"
                @click="editingId = null"
              >
                取消
              </button>
            </div>
          </div>

          <p v-else class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span class="truncate font-medium">{{ u.name }}</span>
            <span
              v-if="u.role === 'super_admin'"
              class="eyebrow shrink-0 !text-accent"
            >
              超管
            </span>
            <span
              v-if="u.id === me?.id"
              class="status status-ok"
            >
              当前登录
            </span>
          </p>

          <div class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-faint">
            <span class="truncate">{{ u.email }}</span>
            <span class="meta-sep" :title="`${u.commentCount} 条评论`">
              <span class="inline-flex items-center gap-1">
                <Icon name="lucide:message-square" class="size-3" />
                {{ u.commentCount }}
              </span>
            </span>
            <span class="meta-sep max-sm:hidden">注册 {{ formatDate(u.createdAt, 'yyyy-MM-dd') }}</span>
            <span v-if="u.lastLoginAt" class="meta-sep max-md:hidden">
              最后登录 {{ formatDate(u.lastLoginAt, 'M-d HH:mm') }}
            </span>
            <span v-else class="meta-sep max-md:hidden">从未登录</span>
          </div>
        </div>

        <div v-if="editingId !== u.id" class="flex shrink-0 items-center gap-1">
          <button
            type="button"
            title="改昵称"
            aria-label="改昵称"
            class="icon-btn"
            @click="startEdit(u.id, u.name)"
          >
            <Icon name="lucide:pencil" class="size-4" />
          </button>

          <!--
            超管和自己都不给删。数据库有部分唯一索引保证只有一个超管,
            接口层也挡了,这里再隐藏入口 —— 三层里最外面这层只是省得误点。
          -->
          <AdminDeleteButton
            v-if="u.role !== 'super_admin' && u.id !== me?.id"
            icon-only
            @confirm="remove(u.id)"
          />
          <span v-else class="size-8" />
        </div>
      </li>
      </ul>

      <AdminPagination :total="total" :page="page" :limit="LIMIT" @goto="goto" />
    </AdminDataShell>
  </div>
</template>
