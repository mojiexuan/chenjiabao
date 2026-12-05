<script setup lang="ts">
import type { AdminToolCategory } from '#shared/types/toolbox'

defineProps<{
  categories: AdminToolCategory[]
  editing: number | 'new'
  pending: boolean
}>()

defineEmits<{ save: []; cancel: [] }>()

const name = defineModel<string>('name', { required: true })
const categoryId = defineModel<number | null>('categoryId', { required: true })
const order = defineModel<number>('order', { required: true })

const inputCls = 'field'
</script>

<template>
  <div class="panel mb-8">
    <div class="mb-5 flex items-center justify-between">
      <p class="eyebrow">{{ editing === 'new' ? '添加工具' : '编辑工具' }}</p>
      <button type="button" class="icon-btn" aria-label="取消" @click="$emit('cancel')">
        <Icon name="lucide:x" class="size-4" />
      </button>
    </div>

    <form class="space-y-5" @submit.prevent="$emit('save')">
      <div class="grid grid-cols-1 gap-5 sm:grid-cols-[1fr_12rem_8rem]">
        <label class="block">
          <span class="field-label">工具名 *</span>
          <input
            v-model="name"
            required
            maxlength="100"
            placeholder="例如：Nuxt"
            :class="inputCls"
          />
        </label>
        <label class="block">
          <span class="field-label">分类 *</span>
          <select v-model.number="categoryId" required :class="inputCls">
            <option :value="null" disabled>选择分类</option>
            <option v-for="category in categories" :key="category.id" :value="category.id">
              {{ category.name }}
            </option>
          </select>
        </label>
        <label class="block">
          <span class="field-label">排序</span>
          <input v-model.number="order" type="number" min="0" max="9999" :class="inputCls" />
        </label>
      </div>

      <UiAppButton type="submit" size="sm" :disabled="pending">
        <Icon name="lucide:save" class="size-4" />
        {{ pending ? '保存中…' : editing === 'new' ? '添加' : '保存修改' }}
      </UiAppButton>
    </form>
  </div>
</template>
