<script setup lang="ts">
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

const props = withDefaults(
  defineProps<{
    variant?: Variant
    size?: Size
    to?: string
    href?: string
    type?: 'button' | 'submit'
    disabled?: boolean
  }>(),
  { variant: 'primary', size: 'md', type: 'button' },
)

/*
 * 按钮形态：全圆角胶囊 + 无阴影。
 * 主按钮是墨色实底（不是朱砂）—— 朱砂留给「最重要的那一个点」，
 * 满屏朱砂按钮会稀释它。primary 的 hover 才泛出朱砂，作为反馈。
 */
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-[var(--fg)] text-[var(--bg)] hover:bg-[var(--accent)] hover:text-[var(--on-accent)]',
  secondary:
    'border border-[var(--line-strong)] text-body hover:border-[var(--fg)] hover:bg-[var(--fg)] hover:text-[var(--bg)]',
  ghost: 'text-muted hover:bg-subtle hover:text-body',
  danger: 'bg-[var(--danger)] text-[var(--on-danger)] hover:bg-[var(--fg)] hover:text-[var(--bg)]',
}

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3.5 text-[13px] gap-1.5',
  md: 'h-10 px-5 text-sm gap-2',
  lg: 'h-12 px-7 text-[15px] gap-2.5',
}

const classes = computed(() => [
  'inline-flex items-center justify-center rounded-full font-medium transition-[background-color,color,border-color,transform] duration-300 ease-[var(--ease-out-expo)]',
  'disabled:pointer-events-none disabled:opacity-50 active:scale-[0.97] whitespace-nowrap',
  VARIANTS[props.variant],
  SIZES[props.size],
])
</script>

<template>
  <NuxtLink v-if="to" :to="to" :class="classes">
    <slot />
  </NuxtLink>
  <a v-else-if="href" :href="href" :class="classes" target="_blank" rel="noopener noreferrer">
    <slot />
  </a>
  <button v-else :type="type" :disabled="disabled" :class="classes">
    <slot />
  </button>
</template>
