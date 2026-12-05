<script setup lang="ts">
import type { AdminTool, AdminToolCategory } from '#shared/types/toolbox'

import { adminToolboxApi } from '~/api/admin/toolbox'

const props = defineProps<{
  categories: AdminToolCategory[]
  tools: AdminTool[]
}>()

const emit = defineEmits<{ changed: [] }>()

const toast = useToast()
const pending = ref(false)

const categoryEditing = ref<number | 'new' | null>(null)
const categoryForm = reactive({ name: '', order: 0 })

const toolEditing = ref<number | 'new' | null>(null)
const toolForm = reactive<{ name: string; categoryId: number | null; order: number }>({
  name: '',
  categoryId: null,
  order: 0,
})

const inputCls = 'field'

const toolsOf = (categoryId: number) =>
  props.tools.filter((tool) => tool.categoryId === categoryId)

function closeForms() {
  categoryEditing.value = null
  toolEditing.value = null
}

function startNewCategory() {
  closeForms()
  Object.assign(categoryForm, { name: '', order: 0 })
  categoryEditing.value = 'new'
}

function startEditCategory(category: AdminToolCategory) {
  closeForms()
  Object.assign(categoryForm, { name: category.name, order: category.order })
  categoryEditing.value = category.id
}

function startNewTool(categoryId: number) {
  closeForms()
  Object.assign(toolForm, { name: '', categoryId, order: 0 })
  toolEditing.value = 'new'
}

function startEditTool(tool: AdminTool) {
  closeForms()
  Object.assign(toolForm, {
    name: tool.name,
    categoryId: tool.categoryId,
    order: tool.order,
  })
  toolEditing.value = tool.id
}

async function saveCategory() {
  if (categoryEditing.value === null) return
  if (!categoryForm.name.trim()) {
    toast.error('分类名不能为空')
    return
  }

  pending.value = true
  try {
    const payload = { name: categoryForm.name.trim(), order: categoryForm.order }
    if (categoryEditing.value === 'new') {
      await adminToolboxApi.createCategory(payload)
      toast.success('已添加分类')
    } else {
      await adminToolboxApi.updateCategory(categoryEditing.value, payload)
      toast.success('已更新分类')
    }
    categoryEditing.value = null
    emit('changed')
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  } finally {
    pending.value = false
  }
}

async function saveTool() {
  if (toolEditing.value === null) return
  if (!toolForm.name.trim()) {
    toast.error('工具名不能为空')
    return
  }
  if (!toolForm.categoryId) {
    toast.error('请选择分类')
    return
  }

  pending.value = true
  try {
    const payload = {
      name: toolForm.name.trim(),
      categoryId: toolForm.categoryId,
      order: toolForm.order,
    }
    if (toolEditing.value === 'new') {
      await adminToolboxApi.createTool(payload)
      toast.success('已添加工具')
    } else {
      await adminToolboxApi.updateTool(toolEditing.value, payload)
      toast.success('已更新工具')
    }
    toolEditing.value = null
    emit('changed')
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  } finally {
    pending.value = false
  }
}

async function removeCategory(id: number) {
  try {
    await adminToolboxApi.removeCategory(id)
    toast.success('已删除分类及其下工具')
    categoryEditing.value = null
    emit('changed')
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}

async function removeTool(id: number) {
  try {
    await adminToolboxApi.removeTool(id)
    toast.success('已删除工具')
    toolEditing.value = null
    emit('changed')
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}
</script>

<template>
  <div>
    <div class="mb-8 flex flex-wrap items-center justify-between gap-4">
      <p class="eyebrow">Toolbox / 编辑</p>
      <UiAppButton size="sm" variant="secondary" @click="startNewCategory">
        <Icon name="lucide:plus" class="size-4" />
        添加分类
      </UiAppButton>
    </div>

    <div v-if="categoryEditing !== null" class="panel mb-8">
      <div class="mb-5 flex items-center justify-between">
        <p class="eyebrow">{{ categoryEditing === 'new' ? '添加分类' : '编辑分类' }}</p>
        <button type="button" class="icon-btn" aria-label="取消" @click="categoryEditing = null">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>

      <form class="space-y-5" @submit.prevent="saveCategory">
        <div class="grid grid-cols-1 gap-5 sm:grid-cols-[1fr_8rem]">
          <label class="block">
            <span class="field-label">分类名 *</span>
            <input
              v-model="categoryForm.name"
              required
              maxlength="60"
              placeholder="例如：前端"
              :class="inputCls"
            />
          </label>
          <label class="block">
            <span class="field-label">排序</span>
            <input
              v-model.number="categoryForm.order"
              type="number"
              min="0"
              max="9999"
              :class="inputCls"
            />
          </label>
        </div>

        <UiAppButton type="submit" size="sm" :disabled="pending">
          <Icon name="lucide:save" class="size-4" />
          {{ pending ? '保存中…' : categoryEditing === 'new' ? '添加' : '保存修改' }}
        </UiAppButton>
      </form>
    </div>

    <AdminToolboxToolForm
      v-if="toolEditing !== null"
      v-model:name="toolForm.name"
      v-model:category-id="toolForm.categoryId"
      v-model:order="toolForm.order"
      :categories="categories"
      :editing="toolEditing"
      :pending="pending"
      @save="saveTool"
      @cancel="toolEditing = null"
    />

    <div v-if="!categories.length" class="border-y border-[var(--line-strong)] py-20 text-center">
      <p class="eyebrow">01 · TOOLBOX</p>
      <p class="mt-4 font-serif text-3xl">还没有分类</p>
      <p class="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
        先建一个分类，比如前端、后端、设计，再把常用的工具放进去。
        关于页会按这里的顺序展示。
      </p>
      <UiAppButton class="mt-6" @click="startNewCategory">
        <Icon name="lucide:plus" class="size-4" />
        添加第一个分类
      </UiAppButton>
    </div>

    <div
      v-else
      class="grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4"
    >
      <section
        v-for="(category, i) in categories"
        :key="category.id"
        class="flex flex-col border-t border-[var(--line-strong)] pt-6"
      >
        <div class="flex items-start justify-between gap-3">
          <p class="eyebrow min-w-0 truncate">{{ pad2(i + 1) }} · {{ category.name }}</p>
          <div class="flex shrink-0 items-center gap-1">
            <button
              type="button"
              class="icon-btn"
              :aria-label="`编辑分类 ${category.name}`"
              @click="startEditCategory(category)"
            >
              <Icon name="lucide:pencil" class="size-3.5" />
            </button>
            <AdminDeleteButton icon-only @confirm="removeCategory(category.id)" />
          </div>
        </div>

        <ul class="mt-5 flex-1 space-y-1">
          <li
            v-for="tool in toolsOf(category.id)"
            :key="tool.id"
            class="group flex items-center justify-between gap-2 py-0.5"
          >
            <span class="font-serif text-xl">{{ tool.name }}</span>
            <span
              class="flex shrink-0 items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
            >
              <button
                type="button"
                class="icon-btn"
                :aria-label="`编辑工具 ${tool.name}`"
                @click="startEditTool(tool)"
              >
                <Icon name="lucide:pencil" class="size-3.5" />
              </button>
              <AdminDeleteButton icon-only @confirm="removeTool(tool.id)" />
            </span>
          </li>
        </ul>

        <button
          type="button"
          class="mt-5 inline-flex w-fit items-center gap-1.5 text-xs text-muted transition-colors hover:text-accent"
          @click="startNewTool(category.id)"
        >
          <Icon name="lucide:plus" class="size-3.5" />
          添加工具
        </button>
      </section>

      <button
        type="button"
        class="group flex min-h-32 flex-col items-start border-t border-dashed border-[var(--line-strong)] pt-6 text-left"
        @click="startNewCategory"
      >
        <span class="eyebrow">新分类</span>
        <span
          class="mt-auto inline-flex items-center gap-2 font-serif text-xl text-faint transition-colors group-hover:text-body"
        >
          <Icon name="lucide:plus" class="size-4" />
          添加分类
        </span>
      </button>
    </div>

    <p v-if="categories.length" class="field-hint !mt-10">
      删除分类会连同分类下的工具一起删除；前台只展示有工具的分类。
    </p>
  </div>
</template>
