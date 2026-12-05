<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string
    aspect?: string
  }>(),
  { aspect: 'aspect-[16/9]' },
)

const model = defineModel<string>({ default: '' })

const { upload, uploading } = useUpload()
const toast = useToast()

async function onPick(files: FileList | null) {
  const file = files?.[0]
  if (!file) return
  try {
    const res = await upload(file)
    model.value = res.url
    toast.success('上传成功')
  } catch (err) {
    toast.error(extractError(err, '上传失败'))
  }
}
</script>

<template>
  <div>
    <p class="field-label">{{ label }}</p>

    <div
      v-if="model"
      :class="['relative overflow-hidden rounded-[var(--radius-media)] bg-subtle', aspect]"
    >
      <NuxtImg :src="model" alt="" sizes="400px" class="size-full object-cover" />
      <button
        type="button"
        aria-label="移除图片"
        class="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-[var(--bg)]/90 text-body backdrop-blur-sm transition-colors hover:bg-[var(--fg)] hover:text-[var(--bg)]"
        @click="model = ''"
      >
        <Icon name="lucide:x" class="size-4" />
      </button>
    </div>

    <label
      v-else
      :class="[
        'dropzone',
        aspect,
      ]"
    >
      <Icon
        :name="uploading ? 'lucide:loader-2' : 'lucide:image-plus'"
        :class="['size-5', uploading && 'animate-spin text-accent']"
      />
      <span class="text-xs text-muted">{{ uploading ? '上传中…' : '点击上传' }}</span>
      <input
        type="file"
        accept="image/*"
        class="hidden"
        :disabled="uploading"
        @change="onPick(($event.target as HTMLInputElement).files)"
      />
    </label>

    <input
      v-model="model"
      type="url"
      placeholder="或直接粘贴图片地址"
      :aria-label="`${label}地址`"
      class="field mt-2 !h-9 text-xs"
    />
  </div>
</template>
