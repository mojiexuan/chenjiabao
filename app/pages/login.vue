<script setup lang="ts">
import type { SessionUser } from '~/composables/useAuth'

definePageMeta({ layout: false })

useHead({ title: '登录' })
useSeoMeta({ robots: 'noindex, nofollow' })

const route = useRoute()
const toast = useToast()
const settings = useSettings()
const { loggedIn, setUser, setToken } = useAuth()

const slogan = computed(() =>
  (settings.value.siteDescription || settings.value.siteName)
    .split(/(?<=[，。、；：！？])/)
    .filter(Boolean),
)

const step = ref<'email' | 'code'>('email')
const email = ref('')
const code = ref('')
const pending = ref(false)
const errorMsg = ref('')
const cooldown = ref(0)
const codeInput = ref<{ focus: () => void } | null>(null)

let timer: ReturnType<typeof setInterval> | null = null

// 已登录直接跳走
watchEffect(() => {
  if (loggedIn.value) navigateTo(redirectTarget(), { replace: true })
})

function redirectTarget(): string {
  const from = route.query.from as string | undefined
  // 只允许站内相对路径，防开放重定向
  return from && from.startsWith('/') && !from.startsWith('//') ? from : '/'
}

function startCooldown(seconds = 60) {
  cooldown.value = seconds
  if (timer) clearInterval(timer)
  timer = setInterval(() => {
    cooldown.value--
    if (cooldown.value <= 0 && timer) clearInterval(timer)
  }, 1000)
}

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

async function sendCode() {
  pending.value = true
  errorMsg.value = ''
  try {
    const res = await $fetch<{ message: string }>('/api/auth/send-code', {
      method: 'POST',
      body: { email: email.value },
    })
    toast.success(res.message)
    step.value = 'code'
    startCooldown()
    await nextTick()
    codeInput.value?.focus()
  } catch (err) {
    errorMsg.value = extractError(err, '发送失败，请稍后再试')
  } finally {
    pending.value = false
  }
}

async function verify() {
  pending.value = true
  errorMsg.value = ''
  try {
    const res = await $fetch<{
      message: string
      created: boolean
      user: SessionUser
      token: string
    }>('/api/auth/verify-code', {
      method: 'POST',
      body: { email: email.value, code: code.value },
    })
    // JWT 存进 localStorage，Cookie 由接口响应头下发；两者有效期都是 30 天
    setToken(res.token)
    // 接口已返回完整用户信息，直接写入状态，省一次 session 往返
    setUser(res.user)
    toast.success(res.message)
    await navigateTo(redirectTarget(), { replace: true })
  } catch (err) {
    errorMsg.value = extractError(err, '验证失败')
    code.value = ''
  } finally {
    pending.value = false
  }
  // 失败后焦点回到格子上，直接重输。要等 pending 落下、输入框解除 disabled 才聚焦得上
  if (errorMsg.value) {
    await nextTick()
    codeInput.value?.focus()
  }
}

function backToEmail() {
  step.value = 'email'
  code.value = ''
  errorMsg.value = ''
}

// 粘贴或输满 6 位自动提交
watch(code, (v) => {
  const digits = v.replace(/\D/g, '').slice(0, 6)
  if (digits !== v) code.value = digits
  // 重新开始输入就收起上一次的错误，格子回到墨色
  if (digits.length > 0 && errorMsg.value) errorMsg.value = ''
  if (digits.length === 6 && !pending.value) verify()
})
</script>

<template>
  <!--
    左右对开：左边墨色底 + 圆相 + 口号（桌面端才有），右边纸面上的表单。
    表单本身不套卡片 —— 一页纸只做一件事，不需要再框一次。
  -->
  <div class="grid grid-cols-1 min-h-dvh bg-page text-body lg:grid-cols-2">
    <aside
      class="relative hidden flex-col justify-between overflow-hidden bg-[var(--surface-ink)] p-12 text-[var(--surface-ink-fg)] lg:flex"
      aria-hidden="true"
    >
      <div class="absolute -right-[12%] top-1/2 w-[85%] -translate-y-1/2 opacity-90">
        <HomeEnsoMark class="size-full" />
      </div>
      <p class="eyebrow relative !text-[var(--surface-ink-fg-3)]">{{ settings.siteName }} · Sign in</p>
      <!-- 按标点分短句、每句 nowrap：断行只落在逗号处，不会把「通灵」拆成两行 -->
      <p class="relative max-w-[12em] font-serif text-[clamp(2.25rem,3.6vw,3.5rem)] leading-[1.25]">
        <span v-for="(c, i) in slogan" :key="i" class="whitespace-nowrap">{{ c }}</span>
      </p>
    </aside>

    <div class="flex flex-col px-6 py-8 sm:px-12">
      <NuxtLink to="/" class="group inline-flex items-center gap-2.5 self-start">
        <SharedBrandMark size="size-8" text-class="text-sm" />
        <span class="font-serif text-[18px] font-medium tracking-[0.06em]">{{ settings.siteName }}</span>
      </NuxtLink>

      <div class="mx-auto my-auto w-full max-w-sm py-16">
        <template v-if="step === 'email'">
          <p class="eyebrow">01 / 邮箱</p>
          <h1 class="mt-4 font-serif text-4xl">登录 / 注册</h1>
          <p class="mt-4 text-[15px] leading-relaxed text-muted">
            输入邮箱，我们发一个验证码给你。没有账号会自动创建。
          </p>

          <form class="mt-10" @submit.prevent="sendCode">
            <label class="block">
              <span class="eyebrow block">邮箱</span>
              <input
                v-model="email"
                type="email"
                required
                autocomplete="email"
                placeholder="you@example.com"
                class="h-12 w-full border-b border-[var(--line-strong)] bg-transparent text-lg outline-none transition-colors placeholder:text-faint focus:border-[var(--fg)]"
              />
            </label>

            <p v-if="errorMsg" role="alert" class="mt-4 text-sm text-[var(--danger)]">
              {{ errorMsg }}
            </p>

            <UiAppButton type="submit" size="lg" class="mt-8 w-full" :disabled="pending">
              <Icon :name="pending ? 'lucide:loader-2' : 'lucide:mail'" :class="['size-4', pending && 'animate-spin']" />
              {{ pending ? '发送中…' : '获取验证码' }}
            </UiAppButton>
          </form>
        </template>

        <template v-else>
          <p class="eyebrow">02 / 验证码</p>
          <h1 class="mt-4 font-serif text-4xl">输入验证码</h1>
          <p class="mt-4 text-[15px] leading-relaxed text-muted">
            已发送到 <span class="text-body">{{ email }}</span>，10 分钟内有效。
          </p>

          <form class="mt-10" @submit.prevent="verify">
            <p class="eyebrow mb-4">6 位验证码</p>
            <UiOtpInput ref="codeInput" v-model="code" :error="!!errorMsg" :disabled="pending" />

            <p v-if="errorMsg" role="alert" class="mt-4 text-sm text-[var(--danger)]">
              {{ errorMsg }}
            </p>

            <UiAppButton
              type="submit"
              size="lg"
              class="mt-8 w-full"
              :disabled="pending || code.length !== 6"
            >
              <Icon
                :name="pending ? 'lucide:loader-2' : 'lucide:log-in'"
                :class="['size-4', pending && 'animate-spin']"
              />
              {{ pending ? '验证中…' : '登录' }}
            </UiAppButton>

            <div class="mt-5 flex items-center justify-between text-[13px]">
              <button type="button" class="link-line text-muted hover:text-body" @click="backToEmail">
                换个邮箱
              </button>
              <button
                type="button"
                class="tabular-nums text-muted transition-colors hover:text-body disabled:opacity-50"
                :disabled="cooldown > 0 || pending"
                @click="sendCode"
              >
                {{ cooldown > 0 ? `${cooldown} 秒后可重发` : '重新发送' }}
              </button>
            </div>
          </form>
        </template>
      </div>

      <p class="text-xs text-faint">登录即表示你同意我们把邮箱用于身份识别和评论通知。</p>
    </div>
  </div>
</template>
