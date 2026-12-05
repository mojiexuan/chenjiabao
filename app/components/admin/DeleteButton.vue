<script setup lang="ts">
/**
 * 两段式删除：第一次点击变成「确认删除」，再点才真删。
 * 比 confirm() 体验好，也不会被浏览器拦。
 */
const props = withDefaults(
  defineProps<{
    label?: string
    confirmLabel?: string
    iconOnly?: boolean
    pending?: boolean
  }>(),
  { label: '删除', confirmLabel: '再点一次确认', iconOnly: false, pending: false },
)

const emit = defineEmits<{ confirm: [] }>()

const armed = ref(false)
let timer: ReturnType<typeof setTimeout> | null = null

function handle() {
  if (!armed.value) {
    armed.value = true
    timer = setTimeout(() => (armed.value = false), 4000)
    return
  }
  if (timer) clearTimeout(timer)
  armed.value = false
  emit('confirm')
}

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
})
</script>

<template>
  <button
    v-if="iconOnly"
    type="button"
    :disabled="pending"
    :title="armed ? confirmLabel : label"
    :aria-label="armed ? confirmLabel : label"
    :class="[
      'icon-btn',
      armed ? '!bg-[var(--danger)] !text-[var(--on-danger)]' : 'icon-btn-danger',
    ]"
    @click="handle"
  >
    <Icon :name="pending ? 'lucide:loader-2' : 'lucide:trash-2'" :class="['size-4', pending && 'animate-spin']" />
  </button>

  <UiAppButton
    v-else
    :variant="armed ? 'danger' : 'ghost'"
    :disabled="pending"
    :class="!armed && '!text-[var(--danger)]'"
    @click="handle"
  >
    <Icon :name="pending ? 'lucide:loader-2' : 'lucide:trash-2'" :class="['size-4', pending && 'animate-spin']" />
    {{ armed ? confirmLabel : label }}
  </UiAppButton>
</template>
