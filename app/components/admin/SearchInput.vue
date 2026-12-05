<script setup lang="ts">
const model = defineModel<string>({ default: '' })
const input = ref<HTMLInputElement | null>(null)

defineProps<{
  placeholder?: string
  /** 回车即触发,不等 debounce */
  instant?: boolean
}>()

const emit = defineEmits<{ search: [query: string] }>()

const pending = ref(false)

// 记住上次真正抛出去的词：回车会立刻触发，随后 debounce 还会再到一次，
// 拦掉重复值就不会为同一个词请求两遍
let last = model.value

function fire(q: string) {
  pending.value = false
  if (q === last) return
  last = q
  emit('search', q)
}

const debounced = useDebounceFn(fire, 350)

watch(model, (v) => {
  pending.value = true
  debounced(v)
})

function onEnter() {
  fire(model.value)
  input.value?.blur()
}

function clear() {
  model.value = ''
}

defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <div class="relative flex items-center">
    <Icon
      name="lucide:search"
      :class="[
        'pointer-events-none absolute left-0 size-4 transition-colors',
        pending ? 'animate-pulse text-accent' : 'text-faint',
      ]"
    />
    <input
      ref="input"
      v-model="model"
      type="search"
      :placeholder="placeholder ?? '搜索…'"
      class="field !pl-7 !pr-8 [&::-webkit-search-cancel-button]:appearance-none"
      @keydown.enter="instant && onEnter()"
    />
    <button
      v-if="model"
      type="button"
      title="清空"
      class="absolute right-0 text-faint transition-colors hover:text-body"
      @click="clear"
    >
      <Icon name="lucide:x" class="size-4" />
    </button>
  </div>
</template>
