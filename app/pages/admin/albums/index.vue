<script setup lang="ts">
import { adminAlbumsApi, type AdminAlbumSummary } from '~/api/admin/albums'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '相册管理 · 管理后台' })

const toast = useToast()
const { data: albums, refresh, status: fetchStatus } = useFetch<AdminAlbumSummary[]>(
  adminAlbumsApi.path,
  {
    key: 'admin-albums',
    default: () => [],
  },
)

const creating = ref(false)
const pending = ref(false)
const form = reactive({
  title: '',
  slug: '',
  description: '',
  coverImage: '',
  visible: true,
  order: 0,
})

const inputCls =
  'field'

async function create() {
  pending.value = true
  try {
    const res = await adminAlbumsApi.create({ ...form })
    toast.success('已创建，接着上传照片')
    await navigateTo(`/admin/albums/${res.id}`)
  } catch (err) {
    toast.error(extractError(err, '创建失败'))
    pending.value = false
  }
}

async function remove(id: number) {
  try {
    await adminAlbumsApi.remove(id)
    toast.success('已删除')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}
</script>

<template>
  <div>
    <AdminPageTitle title="相册管理" description="先建相册，再进去批量上传照片">
      <template #action>
        <UiAppButton @click="creating = true">
          <Icon name="lucide:plus" class="size-4" />
          新建相册
        </UiAppButton>
      </template>
    </AdminPageTitle>

    <div v-if="creating" class="panel mb-10">
      <div class="mb-6 flex items-center justify-between">
        <p class="eyebrow">新建相册</p>
        <button type="button" class="icon-btn" aria-label="取消" @click="creating = false">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>

      <form class="space-y-6" @submit.prevent="create">
        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <label class="block">
            <span class="field-label">标题 *</span>
            <input v-model="form.title" required maxlength="255" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">URL slug（留空自动生成）</span>
            <input v-model="form.slug" :class="`${inputCls} font-mono`" />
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

        <AdminImagePicker v-model="form.coverImage" label="封面图" prefix="covers" />

        <label class="flex items-center gap-2.5 text-sm">
          <input v-model="form.visible" type="checkbox" class="size-4" />
          前台显示
        </label>

        <UiAppButton type="submit" size="sm" :disabled="pending">
          <Icon name="lucide:save" class="size-4" />
          {{ pending ? '创建中…' : '创建' }}
        </UiAppButton>
      </form>
    </div>

    <AdminSkeleton v-if="fetchStatus === 'pending' && !albums.length" :rows="4" />

    <div
      v-else-if="!albums.length"
      class="ledger-empty"
    >
      还没有相册
    </div>

    <div v-else class="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      <div v-for="a in albums" :key="a.id" class="group">
        <NuxtLink :to="`/admin/albums/${a.id}`" class="block" tabindex="-1" aria-hidden="true">
          <div class="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-media)] bg-subtle">
            <NuxtImg
              v-if="a.coverImage"
              :src="a.coverImage"
              alt=""
              sizes="100vw md:33vw"
              class="size-full object-cover transition-transform duration-700 ease-[var(--ease-out-expo)] group-hover:scale-[1.03]"
            />
            <div v-else class="grid size-full place-items-center">
              <Icon name="lucide:image" class="size-7 text-faint" />
            </div>
          </div>
        </NuxtLink>

        <div class="flex items-center gap-3 pt-4">
          <div class="min-w-0 flex-1">
            <NuxtLink
              :to="`/admin/albums/${a.id}`"
              class="block truncate font-serif text-lg transition-colors hover:text-accent"
            >
              {{ a.title }}
            </NuxtLink>
            <p class="mt-1.5 flex items-center gap-4 font-mono text-xs text-faint">
              <span class="tabular-nums">{{ a.photoCount }} 张</span>
              <span :class="['status', a.visible ? 'status-ok' : 'status-off']">
                {{ a.visible ? '显示中' : '已隐藏' }}
              </span>
            </p>
          </div>
          <AdminDeleteButton icon-only @confirm="remove(a.id)" />
        </div>
      </div>
    </div>
  </div>
</template>
