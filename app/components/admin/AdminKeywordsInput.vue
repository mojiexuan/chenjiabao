<script setup lang="ts">
const keywords = defineModel<string[]>({ required: true })

const draft = ref('')
const error = ref('')
const inputEl = ref<HTMLInputElement | null>(null)

const MAX_KEYWORD_LENGTH = 40
const MAX_TOTAL_LENGTH = 300

function add() {
  const raw = draft.value.trim()
  if (!raw) return

  // 允许一次性粘贴多个，但每个仍然是一个独立关键词
  const values = raw
    .split(/[,，]/)
    .map((value) => value.trim())
    .filter(Boolean)

  for (const value of values) {
    if (keywords.value.includes(value)) continue
    if (value.length > MAX_KEYWORD_LENGTH) {
      error.value = `单个关键词最多 ${MAX_KEYWORD_LENGTH} 个字符`
      return
    }
    const next = [...keywords.value, value]
    if (next.join(', ').length > MAX_TOTAL_LENGTH) {
      error.value = `关键词总长度最多 ${MAX_TOTAL_LENGTH} 个字符`
      return
    }
    keywords.value = next
  }

  draft.value = ''
  error.value = ''
  nextTick(() => inputEl.value?.focus())
}

function remove(index: number) {
  keywords.value = keywords.value.filter((_, i) => i !== index)
}
</script>

<template>
  <div
    class="rounded-[var(--radius-media)] border border-hairline bg-subtle/40 p-3 transition-colors focus-within:border-[var(--line-strong)]"
  >
    <div class="flex flex-wrap items-center gap-2">
      <span
        v-for="(keyword, index) in keywords"
        :key="keyword"
        class="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-page py-1 pl-3 pr-1.5 text-sm"
      >
        {{ keyword }}
        <button
          type="button"
          class="grid size-5 place-items-center rounded-full text-faint transition-colors hover:bg-subtle hover:text-body"
          :aria-label="`移除关键词 ${keyword}`"
          @click="remove(index)"
        >
          <Icon name="lucide:x" class="size-3" />
        </button>
      </span>

      <input
        ref="inputEl"
        v-model="draft"
        type="text"
        class="min-w-36 flex-1 bg-transparent px-1 py-1 text-sm outline-none placeholder:text-faint"
        placeholder="输入一个关键词，按 Enter 添加"
        @input="error = ''"
        @keydown.enter.prevent="add"
      />

      <button
        type="button"
        class="shrink-0 rounded-full border border-hairline px-3 py-1 text-xs text-muted transition-colors hover:border-[var(--line-strong)] hover:text-body disabled:opacity-40"
        :disabled="!draft.trim()"
        @click="add"
      >
        添加
      </button>
    </div>

    <p v-if="error" class="mt-2 text-xs text-[var(--danger)]">{{ error }}</p>
  </div>
</template>
