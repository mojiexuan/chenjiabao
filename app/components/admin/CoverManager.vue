<script setup lang="ts">
/**
 * 文章封面管理。第一张是主封面（卡片/OG/RSS 用），其余进详情页横幅轮播。
 *
 * 存储上主封面在 posts.coverImage、其余在 post_covers 表，
 * 但这里统一当成一个有序列表处理 —— 编辑时不该关心存哪张表。
 */
export type Cover = { url: string; width?: number | null; height?: number | null }

const covers = defineModel<Cover[]>({ default: () => [] })

const MAX = 8

const { upload, uploading } = useUpload()
const toast = useToast()

const full = computed(() => covers.value.length >= MAX)

async function onPick(files: FileList | null) {
  const list = Array.from(files ?? []).filter((f) => f.type.startsWith('image/'))
  if (!list.length) return

  const room = MAX - covers.value.length
  if (list.length > room) {
    toast.error(`最多 ${MAX} 张，这次只取前 ${room} 张`)
  }

  for (const file of list.slice(0, room)) {
    try {
      const res = await upload(file)
      covers.value = [
        ...covers.value,
        { url: res.url, width: res.width ?? null, height: res.height ?? null },
      ]
    } catch (err) {
      toast.error(extractError(err, `${file.name} 上传失败`))
    }
  }
}

const pasted = ref('')

function addByUrl() {
  const url = pasted.value.trim()
  if (!url) return
  if (covers.value.some((c) => c.url === url)) {
    toast.error('这张已经加过了')
    return
  }
  covers.value = [...covers.value, { url, width: null, height: null }]
  pasted.value = ''
}

function remove(i: number) {
  covers.value = covers.value.filter((_, idx) => idx !== i)
}

/** 上下移动，用来换主封面和调轮播顺序 */
function move(i: number, delta: number) {
  const next = i + delta
  if (next < 0 || next >= covers.value.length) return
  const arr = [...covers.value]
  const [item] = arr.splice(i, 1)
  arr.splice(next, 0, item!)
  covers.value = arr
}

function makePrimary(i: number) {
  move(i, -i)
}
</script>

<template>
  <div>
    <div class="mb-2 flex items-baseline justify-between gap-2">
      <p class="field-label !mb-0">封面</p>
      <p class="font-mono text-xs text-faint tabular-nums">{{ covers.length }}/{{ MAX }}</p>
    </div>

    <ul v-if="covers.length" class="ledger mb-4">
      <li
        v-for="(c, i) in covers"
        :key="c.url"
        class="flex items-center gap-3 py-2.5"
      >
        <!-- 卡片按 4:3 展示，这里也用 4:3，所见即所得 -->
        <div class="relative aspect-[4/3] w-16 shrink-0 overflow-hidden rounded-[var(--radius-media)] bg-subtle">
          <NuxtImg :src="c.url" alt="" sizes="80px" class="size-full object-cover" />
        </div>

        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-2 text-xs">
            <span v-if="i === 0" class="eyebrow inline-flex items-center gap-1.5 !text-accent">
              <span class="size-1.5 rounded-full bg-accent" />
              主封面
            </span>
            <span v-else class="eyebrow">横幅 {{ pad2(i) }}</span>
          </p>
          <p class="mt-1 truncate font-mono text-xs text-faint">{{ c.url }}</p>
        </div>

        <div class="flex shrink-0 items-center gap-0.5">
          <button
            v-if="i > 0"
            type="button"
            title="设为主封面"
            aria-label="设为主封面"
            class="icon-btn"
            @click="makePrimary(i)"
          >
            <Icon name="lucide:star" class="size-3.5" />
          </button>
          <button
            type="button"
            title="上移"
            aria-label="上移"
            :disabled="i === 0"
            class="icon-btn"
            @click="move(i, -1)"
          >
            <Icon name="lucide:chevron-up" class="size-3.5" />
          </button>
          <button
            type="button"
            title="下移"
            aria-label="下移"
            :disabled="i === covers.length - 1"
            class="icon-btn"
            @click="move(i, 1)"
          >
            <Icon name="lucide:chevron-down" class="size-3.5" />
          </button>
          <button
            type="button"
            title="移除"
            aria-label="移除"
            class="icon-btn icon-btn-danger"
            @click="remove(i)"
          >
            <Icon name="lucide:x" class="size-3.5" />
          </button>
        </div>
      </li>
    </ul>

    <label
      v-if="!full"
      class="dropzone h-28"
    >
      <Icon
        :name="uploading ? 'lucide:loader-2' : 'lucide:image-plus'"
        :class="['size-5', uploading && 'animate-spin text-accent']"
      />
      <span class="text-xs text-muted">
        {{ uploading ? '上传中…' : covers.length ? '再加一张' : '点击上传，可多选' }}
      </span>
      <input
        type="file"
        accept="image/*"
        multiple
        class="hidden"
        :disabled="uploading"
        @change="onPick(($event.target as HTMLInputElement).files)"
      />
    </label>

    <div v-if="!full" class="mt-2 flex items-end gap-2">
      <input
        v-model="pasted"
        type="url"
        placeholder="或粘贴图片地址"
        aria-label="封面图片地址"
        class="field !h-9 min-w-0 flex-1 text-xs"
        @keydown.enter.prevent="addByUrl"
      />
      <button
        type="button"
        :disabled="!pasted.trim()"
        class="h-8 shrink-0 rounded-full border border-[var(--line-strong)] px-3.5 text-xs text-muted transition-colors hover:border-[var(--fg)] hover:text-body disabled:opacity-40"
        @click="addByUrl"
      >
        添加
      </button>
    </div>

    <p class="field-hint">
      第一张是主封面，用在文章卡片和分享图；全部封面会作为详情页顶部的通栏背景轮播。
    </p>
  </div>
</template>
