<script setup lang="ts">
import { postsApi } from '~/api/posts'

const props = defineProps<{ slug: string }>()

const toast = useToast()
const copying = ref<'markdown' | 'llm' | null>(null)

async function writeClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }

  // 局域网 http 下没有 Clipboard API，退回到旧方案
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  const ok = document.execCommand('copy')
  area.remove()
  if (!ok) throw new Error('copy failed')
}

async function copy(kind: 'markdown' | 'llm') {
  if (copying.value) return
  copying.value = kind
  try {
    const { markdown, llm } = await postsApi.exportText(props.slug)
    await writeClipboard(kind === 'markdown' ? markdown : llm)
    toast.success(kind === 'markdown' ? 'Markdown 已复制' : 'LLM 文本已复制')
  } catch {
    toast.error('复制失败，请稍后重试')
  } finally {
    copying.value = null
  }
}

const btn =
  'capsule capsule--md border border-[var(--line-strong)] text-xs text-muted transition-colors duration-300 hover:border-[var(--fg)] hover:bg-[var(--fg)] hover:text-[var(--bg)] disabled:cursor-wait disabled:opacity-50'
</script>

<template>
  <div class="flex items-center gap-2">
    <span class="eyebrow mr-2">导出</span>

    <button
      type="button"
      title="复制 Markdown"
      aria-label="复制 Markdown"
      :class="btn"
      :disabled="copying !== null"
      @click="copy('markdown')"
    >
      <Icon
        :name="copying === 'markdown' ? 'lucide:loader-2' : 'lucide:file-code-2'"
        :class="['size-4', copying === 'markdown' && 'animate-spin']"
      />
      Markdown
    </button>

    <button
      type="button"
      title="复制给 LLM"
      aria-label="复制给 LLM"
      :class="btn"
      :disabled="copying !== null"
      @click="copy('llm')"
    >
      <Icon
        :name="copying === 'llm' ? 'lucide:loader-2' : 'lucide:bot'"
        :class="['size-4', copying === 'llm' && 'animate-spin']"
      />
      LLM
    </button>
  </div>
</template>
