<script setup lang="ts">
/**
 * 分享。优先用系统原生分享面板（移动端体验最好），
 * 不支持时回落到复制链接 —— 不放各平台按钮，那些图标在国内多半点不动。
 */
const props = defineProps<{ title: string; path: string }>()

const toast = useToast()
const siteUrl = useSiteUrl()

const fullUrl = computed(() => `${siteUrl.value}${props.path}`)
const copied = ref(false)

/*
 * navigator.share 只在 https 或 localhost 下存在。
 * 必须挂载后再判断：原来用 computed + import.meta.client，服务端算出 false、
 * 客户端水合时算出 true，按钮凭空多出一个，Vue 报 hydration mismatch。
 */
const canNativeShare = ref(false)
onMounted(() => {
  canNativeShare.value = 'share' in navigator
})

async function nativeShare() {
  try {
    await navigator.share({ title: props.title, url: fullUrl.value })
  } catch {
    // 用户取消分享会 reject，不算错误
  }
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(fullUrl.value)
    copied.value = true
    toast.success('链接已复制')
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    toast.error('复制失败，请手动复制地址栏')
  }
}

const WEIBO = computed(
  () =>
    `https://service.weibo.com/share/share.php?url=${encodeURIComponent(fullUrl.value)}&title=${encodeURIComponent(props.title)}`,
)

const btn =
  'grid size-10 place-items-center rounded-full border border-[var(--line-strong)] text-muted transition-colors duration-300 hover:border-[var(--fg)] hover:bg-[var(--fg)] hover:text-[var(--bg)]'
</script>

<template>
  <div class="flex items-center gap-2">
    <span class="eyebrow mr-2">分享</span>

    <button v-if="canNativeShare" type="button" aria-label="分享" :class="btn" @click="nativeShare">
      <Icon name="lucide:share-2" class="size-4" />
    </button>

    <button
      type="button"
      :aria-label="copied ? '已复制' : '复制链接'"
      :class="btn"
      @click="copyLink"
    >
      <Icon :name="copied ? 'lucide:check' : 'lucide:link'" class="size-4" />
    </button>

    <a :href="WEIBO" target="_blank" rel="noopener nofollow" aria-label="分享到微博" :class="btn">
      <Icon name="lucide:message-circle" class="size-4" />
    </a>
  </div>
</template>
