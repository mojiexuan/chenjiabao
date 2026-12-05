<script setup lang="ts">
import type { AdminTool, AdminToolCategory } from '#shared/types/toolbox'

import { adminToolboxApi } from '~/api/admin/toolbox'

const props = defineProps<{
  categories: AdminToolCategory[]
  tools: AdminTool[]
}>()

const emit = defineEmits<{ changed: [] }>()

const toast = useToast()
const editing = ref<number | 'new' | null>(null)
const pending = ref(false)

const form = reactive({ name: '', order: 0 })
const inputCls = 'field'

const toolCount = (categoryId: number) =>
  props.tools.filter((tool) => tool.categoryId === categoryId).length

function startNew() {
  Object.assign(form, { name: '', order: 0 })
  editing.value = 'new'
}

function startEdit(category: AdminToolCategory) {
  Object.assign(form, { name: category.name, order: category.order })
  editing.value = category.id
}

async function save() {
  if (editing.value === null) return
  if (!form.name.trim()) {
    toast.error('分类名不能为空')
    return
  }

  pending.value = true
  try {
    const payload = { name: form.name.trim(), order: form.order }
    if (editing.value === 'new') {
      await adminToolboxApi.createCategory(payload)
      toast.success('已添加分类')
    } else {
      await adminToolboxApi.updateCategory(editing.value, payload)
      toast.success('已更新分类')
    }
    editing.value = null
    emit('changed')
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  } finally {
    pending.value = false
  }
}

async function remove(id: number) {
  try {
    await adminToolboxApi.removeCategory(id)
    toast.success('已删除分类及其下工具')
    emit('changed')
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}
</script>

<template>
  <section class="mb-14">
    <div class="mb-5 flex items-center justify-between gap-4">
      <h2 class="font-serif text-xl">分类</h2>
      <UiAppButton size="sm" variant="secondary" @click="startNew">
        <Icon name="lucide:plus" class="size-4" />
        添加分类
      </UiAppButton>
    </div>

    <div v-if="editing !== null" class="panel mb-6">
      <div class="mb-5 flex items-center justify-between">
        <p class="eyebrow">{{ editing === 'new' ? '添加分类' : '编辑分类' }}</p>
        <button type="button" class="icon-btn" aria-label="取消" @click="editing = null">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>

      <form class="space-y-5" @submit.prevent="save">
        <div class="grid grid-cols-1 gap-5 sm:grid-cols-[1fr_8rem]">
          <label class="block">
            <span class="field-label">分类名 *</span>
            <input
              v-model="form.name"
              required
              maxlength="60"
              placeholder="例如：前端"
              :class="inputCls"
            />
          </label>
          <label class="block">
            <span class="field-label">排序</span>
            <input v-model.number="form.order" type="number" min="0" max="9999" :class="inputCls" />
          </label>
        </div>

        <UiAppButton type="submit" size="sm" :disabled="pending">
          <Icon name="lucide:save" class="size-4" />
          {{ pending ? '保存中…' : editing === 'new' ? '添加' : '保存修改' }}
        </UiAppButton>
      </form>
    </div>

    <div v-if="!categories.length" class="ledger-empty">还没有分类，先添加一个</div>

    <ul v-else class="ledger">
      <li
        v-for="category in categories"
        :key="category.id"
        class="flex items-center gap-4 px-2 py-4 md:px-3"
      >
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm">{{ category.name }}</p>
          <p class="mt-0.5 font-mono text-xs text-faint">
            排序 {{ category.order }} · {{ toolCount(category.id) }} 个工具
          </p>
        </div>

        <button
          type="button"
          class="link-line shrink-0 text-xs text-muted hover:text-body"
          @click="startEdit(category)"
        >
          编辑
        </button>
        <AdminDeleteButton icon-only @confirm="remove(category.id)" />
      </li>
    </ul>

    <p v-if="categories.length" class="field-hint !mt-3">
      删除分类会连同分类下的工具一起删除。
    </p>
  </section>
</template>
