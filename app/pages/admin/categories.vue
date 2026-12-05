<script setup lang="ts">
import { DEFAULT_CATEGORY_COLOR } from '#shared/constants/site'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '分类管理 · 管理后台' })

type Category = {
  id: number
  slug: string
  name: string
  description: string | null
  color: string
  order: number
  postCount: number
}

const toast = useToast()
const { data: categories, refresh } = useFetch('/api/admin/categories', {
  key: 'admin-categories',
  default: () => [] as Category[],
})

const editing = ref<number | 'new' | null>(null)
const pending = ref(false)

const blank = () => ({
  name: '',
  slug: '',
  description: '',
  color: DEFAULT_CATEGORY_COLOR,
  order: 0,
})
const form = reactive(blank())

function startNew() {
  Object.assign(form, blank())
  editing.value = 'new'
}

function startEdit(c: Category) {
  Object.assign(form, {
    name: c.name,
    slug: c.slug,
    description: c.description ?? '',
    color: c.color,
    order: c.order,
  })
  editing.value = c.id
}

const inputCls =
  'field'

async function save() {
  pending.value = true
  try {
    if (editing.value === 'new') {
      await $fetch('/api/admin/categories', { method: 'POST', body: { ...form } })
      toast.success('已创建')
    } else {
      await $fetch(`/api/admin/categories/${editing.value}`, {
        method: 'PUT',
        body: { ...form },
      })
      toast.success('已更新')
    }
    editing.value = null
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  } finally {
    pending.value = false
  }
}

async function remove(id: number) {
  try {
    await $fetch(`/api/admin/categories/${id}`, { method: 'DELETE' })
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
      title="分类管理"
      description="每篇文章只能属于一个分类，颜色会用在前台标签上"
    />

    <div class="space-y-4">
      <div v-if="editing === 'new'" class="panel">
        <div class="mb-6 flex items-center justify-between">
          <p class="eyebrow">新建分类</p>
          <button type="button" class="icon-btn" aria-label="取消" @click="editing = null">
          <Icon name="lucide:x" class="size-4" />
          </button>
        </div>

        <form class="space-y-6" @submit.prevent="save">
          <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <label class="block">
              <span class="field-label">名称 *</span>
              <input v-model="form.name" required maxlength="100" :class="inputCls" />
            </label>
            <label class="block">
              <span class="field-label">URL slug（留空自动生成）</span>
              <input v-model="form.slug" :class="`${inputCls} font-mono`" />
            </label>
            <label class="block">
              <span class="field-label">主题色</span>
              <input
                v-model="form.color"
                type="color"
                class="h-10 w-full cursor-pointer rounded-full border border-[var(--line-strong)] bg-transparent p-1"
              />
            </label>
            <label class="block">
              <span class="field-label">排序（越小越靠前）</span>
              <input v-model.number="form.order" type="number" min="0" :class="inputCls" />
            </label>
          </div>
          <label class="block">
            <span class="field-label">描述</span>
            <textarea
              v-model="form.description"
              rows="2"
              class="field"
            />
          </label>
          <UiAppButton type="submit" size="sm" :disabled="pending">
            <Icon name="lucide:save" class="size-4" />
            {{ pending ? '保存中…' : '创建' }}
          </UiAppButton>
        </form>
      </div>

      <UiAppButton v-else size="sm" @click="startNew">
        <Icon name="lucide:plus" class="size-4" />
        新建分类
      </UiAppButton>

      <ul class="ledger">
        <li
          v-for="c in categories"
          :key="c.id"
          :class="editing === c.id ? 'panel !rounded-none' : 'px-2 py-5 md:px-3'"
        >
          <template v-if="editing === c.id">
            <div class="mb-6 flex items-center justify-between">
              <p class="eyebrow">编辑「{{ c.name }}」</p>
              <button type="button" aria-label="取消" class="icon-btn" @click="editing = null">
                <Icon name="lucide:x" class="size-4" />
              </button>
            </div>
            <form class="space-y-6" @submit.prevent="save">
              <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <label class="block">
                  <span class="field-label">名称 *</span>
                  <input v-model="form.name" required maxlength="100" :class="inputCls" />
                </label>
                <label class="block">
                  <span class="field-label">URL slug</span>
                  <input v-model="form.slug" :class="`${inputCls} font-mono`" />
                </label>
                <label class="block">
                  <span class="field-label">主题色</span>
                  <input
                    v-model="form.color"
                    type="color"
                    class="h-10 w-full cursor-pointer rounded-full border border-[var(--line-strong)] bg-transparent p-1"
                  />
                </label>
                <label class="block">
                  <span class="field-label">排序</span>
                  <input v-model.number="form.order" type="number" min="0" :class="inputCls" />
                </label>
              </div>
              <label class="block">
                <span class="field-label">描述</span>
                <textarea
                  v-model="form.description"
                  rows="2"
                  class="field"
                />
              </label>
              <UiAppButton type="submit" size="sm" :disabled="pending">
                <Icon name="lucide:save" class="size-4" />
                {{ pending ? '保存中…' : '保存修改' }}
              </UiAppButton>
            </form>
          </template>

          <div v-else class="flex items-center gap-4">
            <span class="size-3 shrink-0 rounded-full" :style="{ backgroundColor: c.color }" />
            <div class="min-w-0 flex-1">
              <p class="truncate font-serif text-base">{{ c.name }}</p>
              <p class="mt-0.5 truncate font-mono text-xs text-faint">/{{ c.slug }}</p>
            </div>
            <span class="shrink-0 font-mono text-xs text-faint tabular-nums">{{ c.postCount }} 篇</span>
            <button
              type="button"
              class="link-line shrink-0 text-xs text-muted hover:text-body"
              @click="startEdit(c)"
            >
              编辑
            </button>
            <AdminDeleteButton icon-only @confirm="remove(c.id)" />
          </div>
        </li>

        <li v-if="!categories.length" class="px-5 py-10 text-center text-sm text-muted">
          还没有分类
        </li>
      </ul>
    </div>
  </div>
</template>
