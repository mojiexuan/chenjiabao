<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'admin' })

const route = useRoute()
const toast = useToast()
const { upload } = useUpload()

const id = computed(() => route.params.id as string)

const { data: album, refresh } = await useFetch(() => `/api/admin/albums/${id.value}`, {
  key: () => `admin-album:${id.value}`,
})

if (!album.value) {
  throw createError({ statusCode: 404, statusMessage: '相册不存在', fatal: true })
}

useHead({ title: `${album.value.title} · 管理后台` })
useAdminCrumb(() => album.value?.title)

const uploadCount = ref(0)
const uploadTotal = ref(0)
const savingMeta = ref(false)

const meta = reactive({
  title: album.value.title,
  slug: album.value.slug,
  description: album.value.description ?? '',
  coverImage: album.value.coverImage ?? '',
  visible: album.value.visible,
  order: album.value.order,
})

const inputCls =
  'field'

async function saveMeta() {
  savingMeta.value = true
  try {
    await $fetch(`/api/admin/albums/${id.value}`, { method: 'PUT', body: { ...meta } })
    toast.success('已保存')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  } finally {
    savingMeta.value = false
  }
}

/** 逐个上传后一次性入库，避免部分成功时留下半套数据 */
async function addPhotos(files: FileList | null) {
  const list = Array.from(files ?? []).filter((f) => f.type.startsWith('image/'))
  if (!list.length) return

  uploadTotal.value = list.length
  uploadCount.value = 0

  const uploaded: { url: string; width: number; height: number }[] = []
  try {
    for (const file of list) {
      const res = await upload(file)
      if (res.width && res.height) {
        uploaded.push({ url: res.url, width: res.width, height: res.height })
      }
      uploadCount.value++
    }

    if (uploaded.length) {
      await $fetch(`/api/admin/albums/${id.value}/photos`, {
        method: 'POST',
        body: { items: uploaded },
      })
      toast.success(`已添加 ${uploaded.length} 张照片`)
      await refresh()
    }
  } catch (err) {
    toast.error(extractError(err, '上传失败'))
  } finally {
    uploadTotal.value = 0
    uploadCount.value = 0
  }
}

async function removePhoto(photoId: number) {
  try {
    await $fetch(`/api/admin/photos/${photoId}`, { method: 'DELETE' })
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}

async function saveCaption(photoId: number, caption: string, location: string) {
  try {
    await $fetch(`/api/admin/photos/${photoId}`, {
      method: 'PATCH',
      body: { caption, location },
    })
    toast.success('已保存')
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  }
}
</script>

<template>
  <div v-if="album">
    <NuxtLink
      to="/admin/albums"
      class="group mb-6 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-body"
    >
      <Icon
        name="lucide:arrow-left"
        class="size-4 transition-transform group-hover:-translate-x-1"
      />
      返回相册列表
    </NuxtLink>

    <AdminPageTitle
      :title="album.title"
      :description="`${album.photos.length} 张照片`"
    >
      <template #action>
        <label
          class="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--fg)] px-5 text-sm font-medium whitespace-nowrap text-[var(--bg)] transition-[background-color,color,transform] duration-300 ease-[var(--ease-out-expo)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--on-accent)] active:scale-[0.97]"
        >
          <Icon
            :name="uploadTotal ? 'lucide:loader-2' : 'lucide:upload'"
            :class="['size-4', uploadTotal && 'animate-spin']"
          />
          {{ uploadTotal ? `上传中 ${uploadCount}/${uploadTotal}` : '批量上传' }}
          <input
            type="file"
            accept="image/*"
            multiple
            class="sr-only"
            :disabled="uploadTotal > 0"
            @change="addPhotos(($event.target as HTMLInputElement).files)"
          />
        </label>
      </template>
    </AdminPageTitle>

    <details class="panel mb-10">
      <summary class="eyebrow cursor-pointer select-none hover:text-body">相册设置</summary>
      <form class="mt-6 space-y-6" @submit.prevent="saveMeta">
        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <label class="block">
            <span class="field-label">标题 *</span>
            <input v-model="meta.title" required maxlength="255" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">URL slug</span>
            <input v-model="meta.slug" :class="`${inputCls} font-mono`" />
          </label>
        </div>
        <label class="block">
          <span class="field-label">描述</span>
          <textarea
            v-model="meta.description"
            rows="2"
            class="field"
          />
        </label>
        <AdminImagePicker v-model="meta.coverImage" label="封面图" prefix="covers" />
        <label class="flex items-center gap-2.5 text-sm">
          <input v-model="meta.visible" type="checkbox" class="size-4" />
          前台显示
        </label>
        <UiAppButton type="submit" size="sm" :disabled="savingMeta">
          <Icon name="lucide:save" class="size-4" />
          {{ savingMeta ? '保存中…' : '保存设置' }}
        </UiAppButton>
      </form>
    </details>

    <div
      v-if="!album.photos.length"
      class="ledger-empty"
    >
      还没有照片，点右上角批量上传
    </div>

    <ul v-else class="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      <li
        v-for="p in album.photos"
        :key="p.id"
        class="group"
      >
        <div class="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-media)] bg-subtle">
          <NuxtImg :src="p.url" alt="" sizes="100vw md:33vw" class="size-full object-cover" />
          <div class="absolute right-2 top-2 transition-opacity duration-300 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
            <AdminDeleteButton icon-only class="overlay-btn" @confirm="removePhoto(p.id)" />
          </div>
        </div>
        <div class="space-y-1 pt-3">
          <input
            :value="p.caption ?? ''"
            placeholder="照片说明"
            class="field !h-8 text-xs"
            @blur="saveCaption(p.id, ($event.target as HTMLInputElement).value, p.location ?? '')"
          />
          <input
            :value="p.location ?? ''"
            placeholder="拍摄地点"
            class="field !h-8 text-xs"
            @blur="saveCaption(p.id, p.caption ?? '', ($event.target as HTMLInputElement).value)"
          />
          <p class="pt-1 font-mono text-xs text-faint">{{ p.width }} × {{ p.height }}</p>
        </div>
      </li>
    </ul>
  </div>
</template>
