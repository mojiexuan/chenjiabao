<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '社交账号 · 管理后台' })

type Social = {
  id: number
  platform: string
  label: string
  url: string
  icon: string
  visible: boolean
  order: number
}

const toast = useToast()
const { data: socials, refresh, status: fetchStatus } = useFetch('/api/admin/socials', {
  key: 'admin-socials',
  default: () => [] as Social[],
})

const editing = ref<number | 'new' | null>(null)
const pending = ref(false)

const blank = () => ({
  platform: '',
  label: '',
  url: '',
  icon: 'github',
  visible: true,
  order: 0,
})
const form = reactive(blank())

// 前台 SocialRow 支持的图标 key
const ICON_KEYS = [
  'github',
  'twitter',
  'x',
  'youtube',
  'bilibili',
  'instagram',
  'mail',
  'wechat',
  'weibo',
  'telegram',
  'zhihu',
  'juejin',
  'linkedin',
  'rss',
]

const inputCls =
  'field'

function startNew() {
  Object.assign(form, blank())
  editing.value = 'new'
}

function startEdit(s: Social) {
  Object.assign(form, {
    platform: s.platform,
    label: s.label,
    url: s.url,
    icon: s.icon,
    visible: s.visible,
    order: s.order,
  })
  editing.value = s.id
}

async function save() {
  pending.value = true
  try {
    if (editing.value === 'new') {
      await $fetch('/api/admin/socials', { method: 'POST', body: { ...form } })
      toast.success('已添加')
    } else {
      await $fetch(`/api/admin/socials/${editing.value}`, { method: 'PUT', body: { ...form } })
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
    await $fetch(`/api/admin/socials/${id}`, { method: 'DELETE' })
    toast.success('已删除')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}
</script>

<template>
  <div>
    <AdminPageTitle title="社交账号" description="会显示在首页、页脚和关于页">
      <template #action>
        <UiAppButton @click="startNew">
          <Icon name="lucide:plus" class="size-4" />
          添加账号
        </UiAppButton>
      </template>
    </AdminPageTitle>

    <div v-if="editing !== null" class="panel mb-10">
      <div class="mb-6 flex items-center justify-between">
        <p class="eyebrow">{{ editing === 'new' ? '添加账号' : '编辑账号' }}</p>
        <button type="button" class="icon-btn" aria-label="取消" @click="editing = null">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>

      <form class="space-y-6" @submit.prevent="save">
        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <label class="block">
            <span class="field-label">平台标识 *</span>
            <input v-model="form.platform" required placeholder="github" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">显示名称 *</span>
            <input v-model="form.label" required placeholder="GitHub" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">链接 *</span>
            <input
              v-model="form.url"
              required
              placeholder="https://github.com/yourname"
              :class="inputCls"
            />
          </label>
          <label class="block">
            <span class="field-label">图标</span>
            <select v-model="form.icon" :class="inputCls">
              <option v-for="k in ICON_KEYS" :key="k" :value="k">{{ k }}</option>
            </select>
          </label>
          <label class="block">
            <span class="field-label">排序</span>
            <input v-model.number="form.order" type="number" min="0" :class="inputCls" />
          </label>
        </div>

        <label class="flex items-center gap-2.5 text-sm">
          <input v-model="form.visible" type="checkbox" class="size-4" />
          前台显示
        </label>

        <UiAppButton type="submit" size="sm" :disabled="pending">
          <Icon name="lucide:save" class="size-4" />
          {{ pending ? '保存中…' : editing === 'new' ? '添加' : '保存修改' }}
        </UiAppButton>
      </form>
    </div>

    <AdminSkeleton v-if="fetchStatus === 'pending' && !socials.length" :rows="4" />

    <div
      v-else-if="!socials.length"
      class="ledger-empty"
    >
      还没有社交账号
    </div>

    <ul v-else class="ledger">
      <li v-for="s in socials" :key="s.id" class="flex items-center gap-4 px-2 py-4 md:px-3">
        <span class="grid size-9 shrink-0 place-items-center rounded-full bg-subtle">
          <Icon :name="`lucide:${s.icon === 'x' ? 'twitter' : s.icon}`" class="size-4" />
        </span>

        <div class="min-w-0 flex-1">
          <p class="truncate text-sm">{{ s.label }}</p>
          <a
            :href="s.url"
            target="_blank"
            rel="noopener"
            class="mt-0.5 block truncate font-mono text-xs text-faint transition-colors hover:text-body"
          >
            {{ s.url }}
          </a>
        </div>

        <span
          :class="['status', s.visible ? 'status-ok' : 'status-off']"
        >
          {{ s.visible ? '显示中' : '已隐藏' }}
        </span>

        <button
          type="button"
          class="link-line shrink-0 text-xs text-muted hover:text-body"
          @click="startEdit(s)"
        >
          编辑
        </button>
        <AdminDeleteButton icon-only @confirm="remove(s.id)" />
      </li>
    </ul>
  </div>
</template>
