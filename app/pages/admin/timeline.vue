<script setup lang="ts">
import type { TimelineInput } from '#shared/schemas/content'
import type { TimelineEntry } from '#shared/types/timeline'

import { adminTimelineApi } from '~/api/admin/timeline'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '时间线 · 管理后台' })

const toast = useToast()

const {
  data: entries,
  refresh,
  status: fetchStatus,
} = useFetch<TimelineEntry[]>(adminTimelineApi.path, {
  key: 'admin-timeline',
  default: () => [] as TimelineEntry[],
})

const editing = ref<number | 'new' | null>(null)
const pending = ref(false)

const two = (n: number) => String(n).padStart(2, '0')
const dateValue = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
const timeValue = (d: Date) =>
  `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`

function blank() {
  const now = new Date()
  return {
    date: dateValue(now),
    time: timeValue(now),
    title: '',
    description: '',
  }
}

const form = reactive(blank())
const inputCls = 'field'

function startNew() {
  Object.assign(form, blank())
  editing.value = 'new'
}

function startEdit(entry: TimelineEntry) {
  const date = new Date(entry.occurredAt)
  Object.assign(form, {
    date: dateValue(date),
    time: timeValue(date),
    title: entry.title,
    description: entry.description,
  })
  editing.value = entry.id
}

/** 日期选择器 + 时间选择器拼成本地时间；2 月 30 日这类要拦下来 */
function toIsoString(): string | null {
  if (!form.date || !form.time) {
    toast.error('请选择日期和时间')
    return null
  }

  const [year, month, day] = form.date.split('-').map(Number)
  const [hour, minute, second = 0] = form.time.split(':').map(Number)
  const date = new Date(year!, month! - 1, day!, hour!, minute!, second)

  const invalid =
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() + 1 !== month ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute ||
    date.getSeconds() !== second

  if (invalid) {
    toast.error('日期或时间不存在，请重新选择')
    return null
  }
  return date.toISOString()
}

async function save() {
  if (editing.value === null) return
  if (!form.title.trim()) {
    toast.error('标题不能为空')
    return
  }

  const occurredAt = toIsoString()
  if (!occurredAt) return

  const payload: TimelineInput = {
    occurredAt,
    title: form.title.trim(),
    description: form.description.trim(),
  }

  pending.value = true
  try {
    if (editing.value === 'new') {
      await adminTimelineApi.create(payload)
      toast.success('已添加')
    } else {
      await adminTimelineApi.update(editing.value, payload)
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
    await adminTimelineApi.remove(id)
    toast.success('已删除')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}
</script>

<template>
  <div>
    <AdminPageTitle title="时间线" description="显示在关于页的「一些节点」，按时间倒序排列">
      <template #action>
        <UiAppButton @click="startNew">
          <Icon name="lucide:plus" class="size-4" />
          添加节点
        </UiAppButton>
      </template>
    </AdminPageTitle>

    <div v-if="editing !== null" class="panel mb-10">
      <div class="mb-6 flex items-center justify-between">
        <p class="eyebrow">{{ editing === 'new' ? '添加节点' : '编辑节点' }}</p>
        <button type="button" class="icon-btn" aria-label="取消" @click="editing = null">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>

      <form class="space-y-6" @submit.prevent="save">
        <div>
          <p class="field-label">发生时间 *</p>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label class="block">
              <span class="mb-1 block font-mono text-[11px] text-faint">日期</span>
              <input
                v-model="form.date"
                type="date"
                min="1900-01-01"
                max="2100-12-31"
                required
                :class="inputCls"
              />
            </label>
            <label class="block">
              <span class="mb-1 block font-mono text-[11px] text-faint">时间（时:分:秒）</span>
              <input
                v-model="form.time"
                type="time"
                step="1"
                required
                :class="inputCls"
              />
            </label>
          </div>
          <p class="field-hint">
            点击日期或时间字段打开系统选择器；时间精确到秒，保存的是你当前的本地时间。
          </p>
        </div>

        <label class="block">
          <span class="field-label">标题 *</span>
          <input
            v-model="form.title"
            required
            maxlength="255"
            placeholder="例如：开始写博客"
            :class="inputCls"
          />
        </label>

        <label class="block">
          <span class="field-label">描述</span>
          <textarea
            v-model="form.description"
            rows="3"
            maxlength="1000"
            placeholder="这一段时间发生了什么"
            :class="inputCls"
          />
        </label>

        <UiAppButton type="submit" size="sm" :disabled="pending">
          <Icon name="lucide:save" class="size-4" />
          {{ pending ? '保存中…' : editing === 'new' ? '添加' : '保存修改' }}
        </UiAppButton>
      </form>
    </div>

    <AdminSkeleton v-if="fetchStatus === 'pending' && !entries.length" :rows="4" />

    <div v-else-if="!entries.length" class="ledger-empty">还没有时间线节点</div>

    <ul v-else class="ledger">
      <li
        v-for="entry in entries"
        :key="entry.id"
        class="flex flex-wrap items-start gap-x-6 gap-y-4 px-2 py-5 md:px-3"
      >
        <div class="w-40 shrink-0">
          <p class="font-mono text-sm">{{ formatDate(entry.occurredAt, 'yyyy-MM-dd') }}</p>
          <p class="mt-1 font-mono text-xs text-faint">
            {{ formatDate(entry.occurredAt, 'HH:mm:ss') }}
          </p>
        </div>

        <div class="min-w-0 flex-1">
          <p class="font-serif text-xl">{{ entry.title }}</p>
          <p v-if="entry.description" class="mt-1.5 leading-relaxed text-muted">
            {{ entry.description }}
          </p>
        </div>

        <div class="flex shrink-0 items-center gap-1">
          <button
            type="button"
            class="link-line text-xs text-muted hover:text-body"
            @click="startEdit(entry)"
          >
            编辑
          </button>
          <AdminDeleteButton icon-only @confirm="remove(entry.id)" />
        </div>
      </li>
    </ul>
  </div>
</template>
