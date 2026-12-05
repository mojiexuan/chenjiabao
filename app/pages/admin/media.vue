<script setup lang="ts">
import { adminMediaApi, type AdminMediaList } from '~/api/admin/media'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '媒体库 · 管理后台' })

const toast = useToast()
const { upload, uploading } = useUpload()

const LIMIT = 48
const page = ref(1)

const { data, refresh, status: fetchStatus } = useFetch<AdminMediaList>(adminMediaApi.path, {
  query: { page, limit: LIMIT },
  key: 'admin-media',
})

const items = computed(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)

function goto(p: number) {
  page.value = p
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

async function onUpload(files: FileList | null) {
  const list = Array.from(files ?? [])
  if (!list.length) return
  try {
    for (const file of list) await upload(file)
    toast.success(`已上传 ${list.length} 个文件`)
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '上传失败'))
  }
}

async function remove(id: number) {
  try {
    await adminMediaApi.remove(id)
    toast.success('已删除')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}

async function copyUrl(url: string) {
  try {
    await navigator.clipboard.writeText(url)
    toast.success('地址已复制')
  } catch {
    toast.error('复制失败，请手动选中')
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
</script>

<template>
  <div>
    <AdminPageTitle title="媒体库" :description="`共 ${total} 个文件`">
      <template #action>
        <label
          class="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--fg)] px-5 text-sm font-medium whitespace-nowrap text-[var(--bg)] transition-[background-color,color,transform] duration-300 ease-[var(--ease-out-expo)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--on-accent)] active:scale-[0.97]"
        >
          <Icon
            :name="uploading ? 'lucide:loader-2' : 'lucide:upload'"
            :class="['size-4', uploading && 'animate-spin']"
          />
          {{ uploading ? '上传中…' : '上传文件' }}
          <input
            type="file"
            accept="image/*,video/mp4,video/webm"
            multiple
            class="sr-only"
            :disabled="uploading"
            @change="onUpload(($event.target as HTMLInputElement).files)"
          />
        </label>
      </template>
    </AdminPageTitle>

    <AdminSkeleton v-if="fetchStatus === 'pending' && !items.length" :rows="4" />

    <div
      v-else-if="!items.length"
      class="ledger-empty"
    >
      还没有文件
    </div>

    <ul v-else class="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
      <li
        v-for="m in items"
        :key="m.id"
        class="group"
      >
        <div class="relative aspect-square overflow-hidden rounded-[var(--radius-media)] bg-subtle">
          <NuxtImg
            v-if="m.mimeType.startsWith('image/')"
            :src="m.url"
            alt=""
            sizes="50vw md:25vw"
            class="size-full object-cover"
          />
          <div v-else class="grid size-full place-items-center">
            <Icon name="lucide:file-video" class="size-8 text-faint" />
          </div>

          <div class="absolute right-2 top-2 flex gap-1.5 transition-opacity duration-300 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
            <button
              type="button"
              aria-label="复制地址"
              title="复制地址"
              class="icon-btn overlay-btn"
              @click="copyUrl(m.url)"
            >
              <Icon name="lucide:copy" class="size-3.5" />
            </button>
            <AdminDeleteButton icon-only class="overlay-btn" @confirm="remove(m.id)" />
          </div>
        </div>

        <div class="pt-3">
          <p class="truncate text-sm" :title="m.filename">{{ m.filename }}</p>
          <p class="mt-1 font-mono text-xs text-faint">
            {{ formatSize(m.size) }}
            <span v-if="m.width && m.height" class="meta-sep ml-3">{{ m.width }}×{{ m.height }}</span>
          </p>
        </div>
      </li>
    </ul>

    <AdminPagination :total="total" :page="page" :limit="LIMIT" @goto="goto" />
  </div>
</template>
