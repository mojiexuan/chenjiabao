<script setup lang="ts">
import type { EditorView } from '@codemirror/view'

/** Markdown 编辑器工具栏。调的是 markdown-commands 里的纯函数，逻辑和 UI 分离 */
const props = defineProps<{ view: EditorView | null; saving?: boolean; wordCount?: number }>()
const emit = defineEmits<{ preview: []; upload: [File] }>()

const { upload, uploading } = useUpload()

function onWrap(marker: string, end = marker) {
  const v = getView()
  if (v) toggleWrap(v, marker, end)
}

function onPrefix(prefix: string) {
  const v = getView()
  if (v) toggleLinePrefix(v, prefix)
}

function onInsert(fn: (v: EditorView) => void) {
  const v = getView()
  if (v) fn(v)
}

function getView(): EditorView | null {
  if (!props.view) {
    console.warn('Editor view not ready')
    return null
  }
  return props.view
}

async function handleImageClick() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0]
    if (file) await uploadAndInsert(file)
  }
  input.click()
}

async function uploadAndInsert(file: File) {
  const v = getView()
  if (!v) return
  try {
    const { url } = await upload(file)
    insertImage(v, url, file.name.replace(/\.\w+$/, ''))
  } catch (err) {
    alert(extractError(err, '上传失败'))
  }
}

// 文件拖进工具栏也触发上传
function onDrop(e: DragEvent) {
  e.preventDefault()
  const file = e.dataTransfer?.files[0]
  if (file && file.type.startsWith('image/')) uploadAndInsert(file)
}

const BTN =
  'grid size-7 place-items-center rounded-full text-faint transition-colors hover:bg-subtle hover:text-body disabled:opacity-50'
</script>

<template>
  <div
    class="sticky top-0 z-10 flex flex-wrap items-center gap-1.5 bg-[var(--bg)]/95 px-1 py-2 backdrop-blur-sm"
    @drop="onDrop"
    @dragover.prevent
  >
    <!-- 加粗、斜体 -->
    <button type="button" :class="BTN" title="加粗 (⌘B)" @click="onWrap('**')">
      <Icon name="lucide:bold" class="size-3.5" />
    </button>
    <button type="button" :class="BTN" title="斜体 (⌘I)" @click="onWrap('*')">
      <Icon name="lucide:italic" class="size-3.5" />
    </button>

    <!-- 标题 H2/H3 -->
    <div class="mx-1 h-4 w-px bg-hairline" />
    <button type="button" :class="BTN" title="二级标题" @click="onPrefix('## ')">
      <span class="font-serif text-xs font-semibold">H2</span>
    </button>
    <button type="button" :class="BTN" title="三级标题" @click="onPrefix('### ')">
      <span class="font-serif text-xs font-semibold">H3</span>
    </button>

    <!-- 引用、代码 -->
    <div class="mx-1 h-4 w-px bg-hairline" />
    <button type="button" :class="BTN" title="引用" @click="onPrefix('> ')">
      <Icon name="lucide:quote" class="size-3.5" />
    </button>
    <button type="button" :class="BTN" title="行内代码" @click="onWrap('`')">
      <Icon name="lucide:code" class="size-3.5" />
    </button>
    <button type="button" :class="BTN" title="代码块" @click="onInsert((v) => insertCodeBlock(v))">
      <Icon name="lucide:code-xml" class="size-3.5" />
    </button>

    <!-- 列表 -->
    <div class="mx-1 h-4 w-px bg-hairline" />
    <button type="button" :class="BTN" title="无序列表" @click="onPrefix('- ')">
      <Icon name="lucide:list" class="size-3.5" />
    </button>
    <button type="button" :class="BTN" title="有序列表" @click="onPrefix('1. ')">
      <Icon name="lucide:list-ordered" class="size-3.5" />
    </button>
    <button type="button" :class="BTN" title="任务列表" @click="onPrefix('- [ ] ')">
      <Icon name="lucide:list-checks" class="size-3.5" />
    </button>

    <!-- 链接、图片 -->
    <div class="mx-1 h-4 w-px bg-hairline" />
    <button type="button" :class="BTN" title="插入链接" @click="onInsert((v) => insertLink(v))">
      <Icon name="lucide:link" class="size-3.5" />
    </button>
    <button
      type="button"
      :class="BTN"
      :disabled="uploading"
      title="上传图片"
      @click="handleImageClick"
    >
      <Icon
        :name="uploading ? 'lucide:loader-2' : 'lucide:image'"
        :class="['size-3.5', uploading && 'animate-spin']"
      />
    </button>

    <!-- 表格、分隔线 -->
    <div class="mx-1 h-4 w-px bg-hairline" />
    <button type="button" :class="BTN" title="插入表格" @click="onInsert((v) => insertTable(v))">
      <Icon name="lucide:table" class="size-3.5" />
    </button>
    <button type="button" :class="BTN" title="分隔线" @click="onInsert((v) => insertDivider(v))">
      <Icon name="lucide:minus" class="size-3.5" />
    </button>

    <!-- 右侧：预览、字数、保存中 -->
    <div class="ml-auto flex items-center gap-2">
      <span v-if="wordCount !== undefined" class="text-xs text-faint">
        {{ wordCount.toLocaleString() }} 字
      </span>
      <button type="button" :class="BTN" title="预览" @click="emit('preview')">
        <Icon name="lucide:eye" class="size-3.5" />
      </button>
      <span v-if="saving" class="flex items-center gap-1.5 text-xs text-faint">
        <Icon name="lucide:loader-2" class="size-3 animate-spin" />
        保存中
      </span>
    </div>
  </div>
</template>
