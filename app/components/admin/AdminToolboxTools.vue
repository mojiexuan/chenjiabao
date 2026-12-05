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

function blank() {
  return {
    name: '',
    categoryId: props.categories[0]?.id ?? null,
    order: 0,
  }
}

const form = reactive(blank())
const inputCls = 'field'

function startNew() {
  Object.assign(form, blank())
  editing.value = 'new'
}

function startEdit(tool: AdminTool) {
  Object.assign(form, {
    name: tool.name,
    categoryId: tool.categoryId,
    order: tool.order,
  })
  editing.value = tool.id
}

function categoryName(categoryId: number) {
  return props.categories.find((category) => category.id === categoryId)?.name ?? '未分类'
}

async function save() {
  if (editing.value === null) return
  if (!form.name.trim()) {
    toast.error('工具名不能为空')
    return
  }
  if (!form.categoryId) {
    toast.error('请先选择分类')
    return
  }

  pending.value = true
  try {
    const payload = {
      name: form.name.trim(),
      categoryId: form.categoryId,
      order: form.order,
    }
    if (editing.value === 'new') {
      await adminToolboxApi.createTool(payload)
      toast.success('已添加工具')
    } else {
      await adminToolboxApi.updateTool(editing.value, payload)
      toast.success('已更新工具')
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
    await adminToolboxApi.removeTool(id)
    toast.success('已删除工具')
    emit('changed')
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}
</script>

<template>
  <section>
    <div class="mb-5 flex items-center justify-between gap-4">
      <h2 class="font-serif text-xl">工具</h2>
      <UiAppButton size="sm" variant="secondary" :disabled="!categories.length" @click="startNew">
        <Icon name="lucide:plus" class="size-4" />
        添加工具
      </UiAppButton>
    </div>

    <div v-if="editing !== null" class="panel mb-6">
      <div class="mb-5 flex items-center justify-between">
        <p class="eyebrow">{{ editing === 'new' ? '添加工具' : '编辑工具' }}</p>
        <button type="button" class="icon-btn" aria-label="取消" @click="editing = null">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>

      <form class="space-y-5" @submit.prevent="save">
        <div class="grid grid-cols-1 gap-5 sm:grid-cols-[1fr_12rem_8rem]">
          <label class="block">
            <span class="field-label">工具名 *</span>
            <input
              v-model="form.name"
              required
              maxlength="100"
              placeholder="例如：Nuxt"
              :class="inputCls"
            />
          </label>
          <label class="block">
            <span class="field-label">分类 *</span>
            <select v-model.number="form.categoryId" required :class="inputCls">
              <option :value="null" disabled>选择分类</option>
              <option v-for="category in categories" :key="category.id" :value="category.id">
                {{ category.name }}
              </option>
            </select>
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

    <div v-if="!categories.length" class="ledger-empty">先创建分类，再添加工具</div>
    <div v-else-if="!tools.length" class="ledger-empty">还没有工具</div>

    <ul v-else class="ledger">
      <li
        v-for="tool in tools"
        :key="tool.id"
        class="flex items-center gap-4 px-2 py-4 md:px-3"
      >
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm">{{ tool.name }}</p>
          <p class="mt-0.5 font-mono text-xs text-faint">
            {{ categoryName(tool.categoryId) }} · 排序 {{ tool.order }}
          </p>
        </div>

        <button
          type="button"
          class="link-line shrink-0 text-xs text-muted hover:text-body"
          @click="startEdit(tool)"
        >
          编辑
        </button>
        <AdminDeleteButton icon-only @confirm="remove(tool.id)" />
      </li>
    </ul>
  </section>
</template>
