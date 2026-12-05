<script setup lang="ts">
/**
 * Markdown 编辑器：工具栏 + CodeMirror + 实时预览。
 *
 * 内容变化由 v-model 通知外层表单，localStorage 草稿在这里自动保存。
 */
const props = defineProps<{
  modelValue: string
  draftKey?: string // localStorage 键，留空表示不启用自动保存
}>()

const emit = defineEmits<{ 'update:modelValue': [string] }>()

const editorEl = ref<HTMLElement | null>(null)
const { view, mount, destroy } = useMarkdownEditor()

const showPreview = ref(false)
const previewHtml = ref('')
const rendering = ref(false)

const wordCount = computed(() => countWords(props.modelValue))

// 从 localStorage 恢复草稿
onMounted(() => {
  if (props.draftKey && !props.modelValue.trim()) {
    const draft = localStorage.getItem(props.draftKey)
    if (draft) {
      emit('update:modelValue', draft)
    }
  }

  if (editorEl.value) {
    mount(
      editorEl.value,
      props.modelValue,
      (v) => emit('update:modelValue', v),
      // 快捷键和工具栏调同一批命令，行为一致
      [
        { key: 'Mod-b', run: (v) => toggleWrap(v, '**') },
        { key: 'Mod-i', run: (v) => toggleWrap(v, '*') },
        { key: 'Mod-k', run: (v) => insertLink(v) },
        { key: 'Mod-e', run: (v) => toggleWrap(v, '`') },
        { key: 'Mod-Shift-k', run: (v) => insertCodeBlock(v) },
        { key: 'Mod-Shift-.', run: (v) => toggleLinePrefix(v, '> ') },
      ],
    )
  }
})

// 自动保存到 localStorage
const saveDraft = useDebounceFn(() => {
  if (props.draftKey) {
    localStorage.setItem(props.draftKey, props.modelValue)
  }
}, 2000)

watch(() => props.modelValue, saveDraft)

onBeforeUnmount(() => {
  destroy()
  // 清草稿由外层提交成功后调用，这里不管
})

// 预览渲染
const renderPreview = useDebounceFn(async () => {
  if (!showPreview.value) return
  rendering.value = true
  try {
    const { html } = await $fetch<{ html: string }>('/api/admin/preview', {
      method: 'POST',
      body: { content: props.modelValue },
    })
    previewHtml.value = html
  } catch {
    previewHtml.value = '<p style="color: var(--danger)">预览渲染失败</p>'
  } finally {
    rendering.value = false
  }
}, 400)

watch([() => props.modelValue, showPreview], () => {
  if (showPreview.value) renderPreview()
})

function togglePreview() {
  showPreview.value = !showPreview.value
  if (showPreview.value) renderPreview()
}

defineExpose({ clearDraft: () => props.draftKey && localStorage.removeItem(props.draftKey) })
</script>

<template>
  <div class="ledger">
    <AdminMarkdownToolbar :view="view" :word-count="wordCount" @preview="togglePreview" />

    <div :class="['relative grid', showPreview ? 'grid-cols-2' : 'grid-cols-1']">
      <!-- 编辑区 -->
      <div class="relative h-[600px] overflow-auto overscroll-contain">
        <div ref="editorEl" class="h-full" />
      </div>

      <!-- 预览区 -->
      <Transition
        enter-from-class="opacity-0 scale-95"
        enter-active-class="transition duration-200"
        leave-to-class="opacity-0 scale-95"
        leave-active-class="transition duration-150"
      >
        <div
          v-if="showPreview"
          class="prose-custom selectable relative h-[600px] overflow-auto overscroll-contain border-l border-hairline p-6"
        >
          <div
            v-if="rendering"
            class="flex h-full items-center justify-center text-sm text-muted"
          >
            <Icon name="lucide:loader-2" class="mr-2 size-4 animate-spin" />
            渲染中…
          </div>
          <!-- eslint-disable-next-line vue/no-v-html -- 预览内容由服务端 unified 管线渲染，仅超管可见 -->
          <div v-else v-html="previewHtml" />
        </div>
      </Transition>
    </div>
  </div>
</template>
