<script setup lang="ts">
/**
 * 6 位验证码格子。
 *
 * 只有一个真实的 <input>，透明地铺在格子上面，格子只负责显示。
 * 不做成 6 个 input：那样粘贴、系统的短信/邮件验证码自动填充（one-time-code）、
 * 读屏和退格跨格都要自己一一补，而且总有一个浏览器会漏。
 *
 * 视觉沿用设计规范的「工具界面容器」：--bg-2 底色 + 媒体圆角，没有描边。
 * 当前格底部一条墨线 + 闪烁光标，填过的格子墨线常驻；出错时整排轻轻一抖、线变 --danger。
 */
const props = withDefaults(
  defineProps<{
    length?: number
    error?: boolean
    disabled?: boolean
    label?: string
  }>(),
  { length: 6, error: false, disabled: false, label: '6 位验证码' },
)

const model = defineModel<string>({ required: true })

const input = ref<HTMLInputElement | null>(null)
const focused = ref(false)

const cells = computed(() => Array.from({ length: props.length }, (_, i) => model.value[i] ?? ''))
/** 光标所在格：已输满时停在最后一格 */
const active = computed(() => Math.min(model.value.length, props.length - 1))

function onInput(e: Event) {
  const el = e.target as HTMLInputElement
  const digits = el.value.replace(/\D/g, '').slice(0, props.length)
  // 非数字直接吞掉，不让它在输入框里闪一下
  if (el.value !== digits) el.value = digits
  model.value = digits
}

/** 光标永远放在末尾：单个输入框里点哪一格都只能从最后续写或退格，和格子显示一致 */
function toEnd() {
  const el = input.value
  if (!el) return
  const n = el.value.length
  requestAnimationFrame(() => el.setSelectionRange(n, n))
}

/* 出错时抖一下。用递增的 key 重放动画，连续两次输错也会再抖 */
const shakeKey = ref(0)
watch(
  () => props.error,
  (v) => {
    if (v) shakeKey.value++
  },
)

defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <div class="relative">
    <div
      :key="shakeKey"
      :class="['grid gap-2 sm:gap-3', shakeKey > 0 && error && 'motion-safe:animate-[otp-shake_0.42s_var(--ease-out-expo)]']"
      :style="{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }"
      aria-hidden="true"
    >
      <span
        v-for="(c, i) in cells"
        :key="i"
        :class="[
          'relative grid h-16 place-items-center overflow-hidden rounded-[var(--radius-media)] bg-subtle font-mono text-3xl tabular-nums transition-colors duration-300 sm:h-[4.5rem]',
          disabled && 'opacity-60',
        ]"
      >
        <!-- 数字落下：从上方 6px 淡入，像盖上去的字 -->
        <Transition
          enter-from-class="opacity-0 motion-safe:-translate-y-1.5"
          enter-active-class="transition-[opacity,transform] duration-300 ease-[var(--ease-out-expo)]"
        >
          <span v-if="c" :key="c + i">{{ c }}</span>
        </Transition>

        <!-- 光标：只在聚焦的当前空格里闪 -->
        <span
          v-if="focused && i === active && !c"
          class="absolute h-8 w-px bg-[var(--fg)] motion-safe:animate-[otp-caret_1.1s_steps(1)_infinite]"
        />

        <!-- 底线：当前格从中间展开成墨线，填过的格子保持；出错整排变 danger -->
        <span
          :class="[
            'absolute inset-x-3 bottom-0 h-[2px] origin-center rounded-full transition-[transform,background-color] duration-500 ease-[var(--ease-out-expo)]',
            error ? 'bg-[var(--danger)]' : 'bg-[var(--fg)]',
            error || c || (focused && i === active) ? 'scale-x-100' : 'scale-x-0',
          ]"
        />
      </span>
    </div>

    <!--
      真正的输入框：铺满整排，透明。字号 16px 是为了防 iOS 聚焦时自动放大页面。
      text-transparent + caret-transparent 让它不和格子里的字重影。
    -->
    <input
      ref="input"
      :value="model"
      :maxlength="length"
      :disabled="disabled"
      :aria-label="label"
      :aria-invalid="error || undefined"
      type="text"
      inputmode="numeric"
      pattern="[0-9]*"
      autocomplete="one-time-code"
      spellcheck="false"
      class="absolute inset-0 size-full cursor-text bg-transparent text-[16px] text-transparent caret-transparent opacity-0 outline-none selection:bg-transparent disabled:cursor-not-allowed"
      @input="onInput"
      @focus="focused = true; toEnd()"
      @blur="focused = false"
      @click="toEnd"
    />
  </div>
</template>

<style>
@keyframes otp-caret {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0;
  }
}

/* 位移不超过 6px，抖两下就停 —— 告诉人「不对」，不是吓人 */
@keyframes otp-shake {
  0%,
  100% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-6px);
  }
  40% {
    transform: translateX(5px);
  }
  60% {
    transform: translateX(-3px);
  }
  80% {
    transform: translateX(2px);
  }
}
</style>
