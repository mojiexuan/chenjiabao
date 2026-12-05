<script setup lang="ts">
import { taxonomyApi } from '~/api/taxonomy'
import type { AdminTagRow } from '#shared/types/taxonomy'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '标签管理 · 管理后台' })

const toast = useToast()
const { data: tags, refresh, status: fetchStatus } = useFetch<AdminTagRow[]>(
  taxonomyApi.tags.path,
  {
    key: 'admin-tags',
    default: () => [],
  },
)

const newName = ref('')
const editingId = ref<number | null>(null)
const editName = ref('')
const pending = ref(false)

async function create() {
  if (!newName.value.trim()) return
  pending.value = true
  try {
    await taxonomyApi.tags.create({ name: newName.value })
    toast.success('已创建')
    newName.value = ''
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '创建失败'))
  } finally {
    pending.value = false
  }
}

function startRename(id: number, name: string) {
  editingId.value = id
  editName.value = name
}

async function rename() {
  pending.value = true
  try {
    await taxonomyApi.tags.update(editingId.value as number, { name: editName.value })
    toast.success('已更新')
    editingId.value = null
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '重命名失败'))
  } finally {
    pending.value = false
  }
}

async function remove(id: number) {
  try {
    await taxonomyApi.tags.remove(id)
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
      title="标签管理"
      description="文章里用逗号分隔就能自动创建标签，这里管理已有的"
    />

    <form class="mb-6 flex gap-3" @submit.prevent="create">
      <input
        v-model="newName"
        maxlength="60"
        placeholder="新标签名称"
        aria-label="新标签名称"
        class="field max-w-xs flex-1"
      />
      <UiAppButton type="submit" :disabled="pending || !newName.trim()">
        <Icon name="lucide:plus" class="size-4" />
        添加
      </UiAppButton>
    </form>

    <AdminSkeleton v-if="fetchStatus === 'pending' && !tags.length" :rows="3" />

    <div
      v-else-if="!tags.length"
      class="ledger-empty"
    >
      还没有标签
    </div>

    <ul v-else class="flex flex-wrap gap-2.5">
      <li
        v-for="t in tags"
        :key="t.id"
        class="group flex h-10 items-center gap-1.5 rounded-full border border-[var(--line-strong)] pl-4 pr-1.5 transition-colors hover:border-[var(--fg)]"
      >
        <template v-if="editingId === t.id">
          <input
            v-model="editName"
            maxlength="60"
            class="field !h-7 w-28"
            @keyup.enter="rename"
            @keyup.esc="editingId = null"
          />
          <button
            type="button"
            aria-label="保存"
            class="icon-btn !size-7 !text-body"
            :disabled="pending"
            @click="rename"
          >
            <Icon name="lucide:check" class="size-4" />
          </button>
          <button type="button" aria-label="取消" class="icon-btn !size-7" @click="editingId = null">
            <Icon name="lucide:x" class="size-4" />
          </button>
        </template>

        <template v-else>
          <span class="text-sm">#{{ t.name }}</span>
          <sup class="font-mono text-[10px] text-faint">{{ t.postCount }}</sup>
          <button
            type="button"
            aria-label="重命名"
            class="icon-btn !size-7"
            @click="startRename(t.id, t.name)"
          >
            <Icon name="lucide:pencil" class="size-3.5" />
          </button>
          <AdminDeleteButton icon-only class="!size-7" @confirm="remove(t.id)" />
        </template>
      </li>
    </ul>
  </div>
</template>
