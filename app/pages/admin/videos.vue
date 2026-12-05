<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '视频管理 · 管理后台' })

type Video = {
  id: number
  title: string
  slug: string
  description: string | null
  provider: 'bilibili' | 'youtube' | 'self'
  videoUrl: string
  thumbnail: string | null
  duration: number | null
  visible: boolean
  order: number
}

const toast = useToast()
const { data: videos, refresh, status: fetchStatus } = useFetch('/api/admin/videos', {
  key: 'admin-videos',
  default: () => [] as Video[],
})

const editing = ref<number | 'new' | null>(null)
const pending = ref(false)

const blank = () => ({
  title: '',
  slug: '',
  description: '',
  provider: 'bilibili' as Video['provider'],
  videoUrl: '',
  thumbnail: '',
  duration: null as number | null,
  visible: true,
  order: 0,
})
const form = reactive(blank())

const inputCls =
  'field'

function startNew() {
  Object.assign(form, blank())
  editing.value = 'new'
}

function startEdit(v: Video) {
  Object.assign(form, {
    title: v.title,
    slug: v.slug,
    description: v.description ?? '',
    provider: v.provider,
    videoUrl: v.videoUrl,
    thumbnail: v.thumbnail ?? '',
    duration: v.duration,
    visible: v.visible,
    order: v.order,
  })
  editing.value = v.id
}

async function save() {
  pending.value = true
  try {
    if (editing.value === 'new') {
      await $fetch('/api/admin/videos', { method: 'POST', body: { ...form } })
      toast.success('已添加')
    } else {
      await $fetch(`/api/admin/videos/${editing.value}`, { method: 'PUT', body: { ...form } })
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

async function toggleVisible(v: Video) {
  try {
    await $fetch(`/api/admin/videos/${v.id}`, {
      method: 'PUT',
      body: {
        title: v.title,
        slug: v.slug,
        description: v.description ?? '',
        provider: v.provider,
        videoUrl: v.videoUrl,
        thumbnail: v.thumbnail ?? '',
        duration: v.duration,
        visible: !v.visible,
        order: v.order,
      },
    })
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '操作失败'))
  }
}

async function remove(id: number) {
  try {
    await $fetch(`/api/admin/videos/${id}`, { method: 'DELETE' })
    toast.success('已删除')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}
</script>

<template>
  <div>
    <AdminPageTitle title="视频管理" description="支持 B站、YouTube 链接，或自托管视频文件">
      <template #action>
        <UiAppButton @click="startNew">
          <Icon name="lucide:plus" class="size-4" />
          添加视频
        </UiAppButton>
      </template>
    </AdminPageTitle>

    <div v-if="editing !== null" class="panel mb-10">
      <div class="mb-6 flex items-center justify-between">
        <p class="eyebrow">{{ editing === 'new' ? '添加视频' : '编辑视频' }}</p>
        <button type="button" class="icon-btn" aria-label="取消" @click="editing = null">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>

      <form class="space-y-6" @submit.prevent="save">
        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <label class="block">
            <span class="field-label">标题 *</span>
            <input v-model="form.title" required maxlength="255" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">URL slug（留空自动生成）</span>
            <input v-model="form.slug" :class="`${inputCls} font-mono`" />
          </label>
          <label class="block">
            <span class="field-label">来源 *</span>
            <select v-model="form.provider" :class="inputCls">
              <option value="bilibili">哔哩哔哩</option>
              <option value="youtube">YouTube</option>
              <option value="self">自托管</option>
            </select>
          </label>
          <label class="block">
            <span class="field-label">
              {{ form.provider === 'self' ? '视频文件地址 *' : '视频链接或 ID *' }}
            </span>
            <input
              v-model="form.videoUrl"
              required
              :placeholder="
                form.provider === 'bilibili'
                  ? 'BV1xx411c7mD 或完整链接'
                  : form.provider === 'youtube'
                    ? 'https://youtu.be/xxxxxxxxxxx'
                    : 'https://cdn.example.com/video.mp4'
              "
              :class="inputCls"
            />
          </label>
          <label class="block">
            <span class="field-label">时长（秒，选填）</span>
            <input v-model.number="form.duration" type="number" min="0" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">排序</span>
            <input v-model.number="form.order" type="number" min="0" :class="inputCls" />
          </label>
        </div>

        <label class="block">
          <span class="field-label">简介</span>
          <textarea
            v-model="form.description"
            rows="2"
            class="field"
          />
        </label>

        <AdminImagePicker v-model="form.thumbnail" label="封面图" prefix="covers" />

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

    <AdminSkeleton v-if="fetchStatus === 'pending' && !videos.length" :rows="4" />

    <div
      v-else-if="!videos.length"
      class="ledger-empty"
    >
      还没有视频
    </div>

    <ul v-else class="ledger">
      <li v-for="v in videos" :key="v.id" class="flex items-center gap-4 px-2 py-4 md:px-3">
        <div
          class="relative aspect-video w-24 shrink-0 overflow-hidden rounded-[var(--radius-media)] bg-subtle"
        >
          <NuxtImg
            v-if="v.thumbnail"
            :src="v.thumbnail"
            alt=""
            sizes="96px"
            class="size-full object-cover"
          />
        </div>

        <div class="min-w-0 flex-1">
          <p class="truncate font-serif text-base">{{ v.title }}</p>
          <p class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-faint">
            <span class="eyebrow">{{ PROVIDER_LABELS[v.provider] }}</span>
            <span v-if="v.duration" class="meta-sep tabular-nums">{{ formatDuration(v.duration) }}</span>
            <span class="meta-sep max-sm:hidden">/{{ v.slug }}</span>
          </p>
        </div>

        <button
          type="button"
          :title="v.visible ? '点击隐藏' : '点击显示'"
          :class="[
            'status h-8 rounded-full px-3 transition-colors hover:bg-subtle',
            v.visible ? 'status-ok' : 'status-off',
          ]"
          @click="toggleVisible(v)"
        >
          {{ v.visible ? '显示中' : '已隐藏' }}
        </button>

        <button
          type="button"
          class="link-line shrink-0 text-xs text-muted hover:text-body"
          @click="startEdit(v)"
        >
          编辑
        </button>
        <AdminDeleteButton icon-only @confirm="remove(v.id)" />
      </li>
    </ul>
  </div>
</template>
