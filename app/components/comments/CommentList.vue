<script setup lang="ts">
import { buildCommentTree, type CommentFlat } from './types'

/**
 * 评论区。顶层评论分页，滚到底自动加载下一页。
 *
 * 首屏第一页随文章接口一起下发（省一次往返），后续页走
 * /api/posts/[slug]/comments。
 */
const props = defineProps<{
  postId: number
  slug: string
  /** 首屏第一页 */
  initial: CommentFlat[]
  /** 顶层评论总数，决定还有没有下一页 */
  totalRoots: number
  /** 含回复的总数，显示在标题上 */
  total: number
  perPage: number
}>()

const emit = defineEmits<{ submitted: [] }>()

const settings = useSettings()
const toast = useToast()
const replyingId = ref<number | null>(null)

const items = ref<CommentFlat[]>([...props.initial])
const page = ref(1)
const loading = ref(false)

/** 已加载的顶层评论数，和 totalRoots 比对判断是否还有下一页 */
const loadedRoots = computed(() => items.value.filter((c) => !c.parentId).length)
const hasMore = computed(() => loadedRoots.value < props.totalRoots)

const tree = computed(() => buildCommentTree(items.value))

// 发表新评论后父组件会 refresh，initial 变化时重置到第一页
watch(
  () => props.initial,
  (next) => {
    items.value = [...next]
    page.value = 1
  },
)

async function loadMore() {
  if (loading.value || !hasMore.value) return
  loading.value = true
  try {
    const res = await $fetch<{ items: CommentFlat[] }>(
      `/api/posts/${encodeURIComponent(props.slug)}/comments`,
      { query: { page: page.value + 1, limit: props.perPage } },
    )
    // 按 id 去重 —— 加载期间有人发了新评论会导致分页错位重复
    const seen = new Set(items.value.map((c) => c.id))
    items.value = [...items.value, ...res.items.filter((c) => !seen.has(c.id))]
    page.value += 1
  } catch (err) {
    toast.error(extractError(err, '加载更多评论失败'))
  } finally {
    loading.value = false
  }
}

/* -------------------------- 滚动自动加载 -------------------------- */

const sentinel = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null

onMounted(() => {
  if (!sentinel.value) return
  observer = new IntersectionObserver(
    ([entry]) => {
      if (entry?.isIntersecting) loadMore()
    },
    // 提前 300px 触发，滚到底时数据已经在路上
    { rootMargin: '0px 0px 300px 0px' },
  )
  observer.observe(sentinel.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})
</script>

<template>
  <section id="comments" class="pt-8">
    <header class="mb-10">
      <p class="eyebrow">回响 / Comments</p>
      <h2 class="mt-3 font-serif text-3xl">
        评论<sup v-if="total" class="ml-1.5 font-mono text-xs text-faint">{{ total }}</sup>
      </h2>
    </header>

    <CommentsCommentForm
      v-if="settings.commentsEnabled && replyingId === null"
      :post-id="postId"
      @submitted="emit('submitted')"
    />

    <p v-else-if="!settings.commentsEnabled" class="border-y border-hairline py-6 text-sm text-muted">
      评论功能已关闭。
    </p>

    <!-- 列表不用卡片：每条之间一条发丝线，像信件往来的记录 -->
    <ul v-if="tree.length" class="mt-14 divide-y divide-[var(--line)] border-t border-[var(--line-strong)]">
      <CommentsCommentItem
        v-for="node in tree"
        :key="node.id"
        :node="node"
        :post-id="postId"
        :replying-id="replyingId"
        @reply="replyingId = $event"
        @submitted="emit('submitted')"
      />
    </ul>

    <p v-if="!total" class="mt-10 font-serif text-lg text-faint">还没有评论，来留下第一句话。</p>

    <!-- 滚动哨兵 + 兜底按钮：IntersectionObserver 不可用时还能手动点 -->
    <div v-if="hasMore" ref="sentinel" class="mt-8 text-center">
      <button
        type="button"
        :disabled="loading"
        class="inline-flex h-10 items-center gap-2 rounded-full border border-[var(--line-strong)] px-5 text-sm text-muted transition-colors hover:border-[var(--fg)] hover:text-body disabled:opacity-60"
        @click="loadMore"
      >
        <Icon
          :name="loading ? 'lucide:loader-2' : 'lucide:chevron-down'"
          :class="['size-4', loading && 'animate-spin']"
        />
        {{ loading ? '加载中…' : `加载更多（还有 ${totalRoots - loadedRoots} 条）` }}
      </button>
    </div>
  </section>
</template>
