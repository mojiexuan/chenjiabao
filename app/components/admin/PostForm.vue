<script setup lang="ts">
import type { Cover } from './CoverManager.vue'

type Category = { id: number; name: string }
type PostData = {
  id: number
  title: string
  slug: string
  excerpt: string | null
  content: string
  coverImage: string | null
  status: 'draft' | 'published'
  featured: boolean
  categoryId: number | null
  publishedAt: string | null
  seoTitle: string | null
  seoDescription: string | null
  ogImage: string | null
  updatedAt: string
  tags: { id: number; name: string }[]
  extraCovers?: Cover[]
}

const props = defineProps<{
  post?: PostData
  categories: Category[]
}>()

const toast = useToast()
const pending = ref(false)
const deleting = ref(false)
const editorRef = ref<{ clearDraft: () => void } | null>(null)

/*
 * 封面在表单里是一个有序列表，提交时才拆成
 * coverImage（第一张）+ extraCovers（其余）—— 和数据库的存储方式对齐。
 */
const covers = ref<Cover[]>([
  ...(props.post?.coverImage ? [{ url: props.post.coverImage }] : []),
  ...(props.post?.extraCovers ?? []),
])

const form = reactive({
  title: props.post?.title ?? '',
  slug: props.post?.slug ?? '',
  excerpt: props.post?.excerpt ?? '',
  content: props.post?.content ?? '',
  status: props.post?.status ?? ('draft' as 'draft' | 'published'),
  featured: props.post?.featured ?? false,
  categoryId: props.post?.categoryId ?? null,
  publishedAt: toLocalInput(props.post?.publishedAt),
  seoTitle: props.post?.seoTitle ?? '',
  seoDescription: props.post?.seoDescription ?? '',
  ogImage: props.post?.ogImage ?? '',
  tagNames: props.post?.tags.map((t) => t.name).join(', ') ?? '',
})

const inputCls = 'field'

/** datetime-local 的值是本地时间，转成带时区的 ISO 交给服务端 */
function payload() {
  const [primary, ...rest] = covers.value
  return {
    ...form,
    coverImage: primary?.url ?? '',
    extraCovers: rest.map((c) => ({ url: c.url, width: c.width, height: c.height })),
    publishedAt: form.publishedAt ? new Date(form.publishedAt).toISOString() : null,
    categoryId: form.categoryId || null,
  }
}

async function save() {
  pending.value = true
  try {
    if (props.post) {
      await $fetch(`/api/admin/posts/${props.post.id}`, { method: 'PUT', body: payload() })
      toast.success('已保存')
    } else {
      const res = await $fetch<{ id: number }>('/api/admin/posts', {
        method: 'POST',
        body: payload(),
      })
      editorRef.value?.clearDraft()
      toast.success('已创建')
      await navigateTo(`/admin/posts/${res.id}`)
    }
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  } finally {
    pending.value = false
  }
}

async function remove() {
  if (!props.post) return
  deleting.value = true
  try {
    await $fetch(`/api/admin/posts/${props.post.id}`, { method: 'DELETE' })
    toast.success('已删除')
    await navigateTo('/admin/posts')
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
    deleting.value = false
  }
}

function toLocalInput(value: string | null | undefined): string {
  if (!value) return ''
  // datetime-local 要的就是本地时间的 yyyy-MM-ddTHH:mm
  return formatDate(value, 'yyyy-MM-ddTHH:mm')
}
</script>

<template>
  <form class="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_20rem] xl:gap-14" @submit.prevent="save">
    <div class="min-w-0 space-y-6">
      <input
        v-model="form.title"
        required
        placeholder="文章标题"
        aria-label="标题"
        class="w-full border-0 bg-transparent font-serif text-[clamp(1.875rem,3.4vw,2.75rem)] leading-tight outline-none placeholder:text-faint"
      />

      <div class="flex items-center gap-2 font-mono text-xs text-faint">
        <span class="shrink-0">/posts/</span>
        <input
          v-model="form.slug"
          :placeholder="form.title ? slugify(form.title) : 'url-slug'"
          aria-label="URL slug"
          class="field !h-8 min-w-0 flex-1 !text-xs"
        />
        <button
          v-if="form.title && !form.slug"
          type="button"
          class="link-line shrink-0 text-accent"
          @click="form.slug = slugify(form.title)"
        >
          自动生成
        </button>
      </div>

      <AdminMarkdownEditor
        ref="editorRef"
        v-model="form.content"
        :draft-key="post ? undefined : 'draft:post'"
      />

      <details class="sheet">
        <summary class="eyebrow cursor-pointer select-none hover:text-body">SEO 设置</summary>
        <div class="mt-4 space-y-4">
          <label class="block">
            <span class="field-label">SEO 标题（留空用文章标题）</span>
            <input v-model="form.seoTitle" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">
              SEO 描述（留空用摘要，建议 120–160 字）
            </span>
            <textarea
              v-model="form.seoDescription"
              rows="3"
              maxlength="500"
              class="field"
            />
          </label>
          <AdminImagePicker v-model="form.ogImage" label="社交分享图" prefix="covers" />
        </div>
      </details>
    </div>

    <aside class="space-y-8">
      <div class="sheet space-y-5">
        <div class="flex items-center justify-between gap-3">
          <UiAppButton type="submit" :disabled="pending">
            <Icon name="lucide:save" class="size-4" />
            {{ pending ? '保存中…' : post ? '保存修改' : '创建文章' }}
          </UiAppButton>
          <a
            v-if="post && post.status === 'published'"
            :href="`/posts/${post.slug}`"
            target="_blank"
            rel="noopener"
            class="link-line inline-flex items-center gap-1 text-xs text-muted hover:text-body"
          >
            查看
            <Icon name="lucide:external-link" class="size-3" />
          </a>
        </div>

        <label class="block">
          <span class="field-label">状态</span>
          <select v-model="form.status" :class="inputCls">
            <option value="draft">草稿</option>
            <option value="published">发布</option>
          </select>
        </label>

        <label class="block">
          <span class="field-label">发布时间（可定时）</span>
          <input v-model="form.publishedAt" type="datetime-local" :class="inputCls" />
        </label>

        <label class="flex items-center gap-2.5 text-sm">
          <input
            v-model="form.featured"
            type="checkbox"
            class="size-4"
          />
          设为精选（首页展示）
        </label>
      </div>

      <div class="sheet space-y-5">
        <label class="block">
          <span class="field-label">分类</span>
          <select v-model="form.categoryId" :class="inputCls">
            <option :value="null">未分类</option>
            <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
        </label>

        <label class="block">
          <span class="field-label">标签（逗号分隔）</span>
          <input v-model="form.tagNames" placeholder="Nuxt, 前端, 笔记" :class="inputCls" />
        </label>

        <label class="block">
          <span class="field-label">摘要（留空自动截取）</span>
          <textarea
            v-model="form.excerpt"
            rows="3"
            maxlength="500"
            class="field"
          />
        </label>
      </div>

      <div class="sheet">
        <AdminCoverManager v-model="covers" />
      </div>

      <AdminDeleteButton
        v-if="post"
        label="删除文章"
        confirm-label="再点一次确认删除"
        :pending="deleting"
        class="w-full"
        @confirm="remove"
      />
    </aside>
  </form>
</template>
