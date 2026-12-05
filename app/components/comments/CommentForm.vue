<script setup lang="ts">
const props = defineProps<{
  postId: number
  parentId?: number
  replyTo?: string
}>()
const emit = defineEmits<{ cancel: []; submitted: [] }>()

const toast = useToast()
const route = useRoute()
const settings = useSettings()
const { user, loggedIn } = useAuth()
const pending = ref(false)

const form = reactive({
  authorName: '',
  authorEmail: '',
  authorWebsite: '',
  content: '',
  nickname: '',
})

/*
 * 下划线输入框：不画盒子，和全站「线」的语言一致。
 * 聚焦时底线从发丝色变成墨色 —— 反馈清楚，但不额外加光晕。
 */
const inputCls =
  'h-11 w-full border-b border-[var(--line-strong)] bg-transparent text-[15px] outline-none transition-colors placeholder:text-faint focus:border-[var(--fg)]'

async function submit() {
  pending.value = true
  try {
    // 登录状态下昵称和邮箱由服务端从会话取，不从表单传
    const identity = loggedIn.value
      ? {}
      : { authorName: form.authorName, authorEmail: form.authorEmail }

    const res = await $fetch<{ message?: string }>('/api/comments', {
      method: 'POST',
      body: {
        postId: props.postId,
        parentId: props.parentId ?? null,
        authorWebsite: form.authorWebsite,
        content: form.content,
        nickname: form.nickname,
        ...identity,
      },
    })
    toast.success(res.message ?? '提交成功')
    Object.assign(form, {
      authorName: '',
      authorEmail: '',
      authorWebsite: '',
      content: '',
      nickname: '',
    })
    emit('submitted')
    emit('cancel')
  } catch (err) {
    toast.error(extractError(err, '提交失败，稍后再试'))
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <form class="relative" @submit.prevent="submit">
    <!-- 蜜罐：视觉与读屏都隐藏，只有机器人会填 -->
    <div class="absolute left-[-9999px]" aria-hidden="true">
      <label>
        Nickname
        <input v-model="form.nickname" type="text" tabindex="-1" autocomplete="off" />
      </label>
    </div>

    <div v-if="replyTo" class="mb-2 flex items-center justify-between gap-3">
      <span class="eyebrow">
        回复 <span class="text-body">@{{ replyTo }}</span>
      </span>
      <button
        type="button"
        aria-label="取消回复"
        class="grid size-7 place-items-center rounded-full text-faint transition-colors hover:bg-subtle hover:text-body"
        @click="emit('cancel')"
      >
        <Icon name="lucide:x" class="size-3.5" />
      </button>
    </div>

    <div v-if="loggedIn" class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <span class="eyebrow">
        以 <span class="text-body">{{ user?.name }}</span> 的身份发表
      </span>
      <input
        v-model="form.authorWebsite"
        type="url"
        placeholder="你的网站（选填）"
        aria-label="网站"
        :class="[inputCls, 'sm:w-60']"
      />
    </div>

    <div v-else class="grid grid-cols-1 gap-x-6 sm:grid-cols-3">
      <input
        v-model="form.authorName"
        required
        maxlength="30"
        placeholder="昵称 *"
        aria-label="昵称"
        autocomplete="nickname"
        :class="inputCls"
      />
      <input
        v-model="form.authorEmail"
        type="email"
        required
        placeholder="邮箱 *（不公开）"
        aria-label="邮箱"
        autocomplete="email"
        :class="inputCls"
      />
      <input
        v-model="form.authorWebsite"
        type="url"
        placeholder="网站（选填）"
        aria-label="网站"
        autocomplete="url"
        :class="inputCls"
      />
    </div>

    <textarea
      v-model="form.content"
      required
      rows="4"
      maxlength="2000"
      :placeholder="replyTo ? `回复 ${replyTo}…` : '写下你的想法…'"
      aria-label="评论内容"
      class="mt-4 w-full resize-y border-b border-[var(--line-strong)] bg-transparent py-3 text-[15px] leading-[1.85] outline-none transition-colors placeholder:text-faint focus:border-[var(--fg)]"
    />

    <div class="mt-5 flex flex-wrap items-center justify-between gap-3">
      <p class="text-xs text-faint">
        <template v-if="settings.commentsRequireApproval">评论需审核后显示。</template>
        <NuxtLink
          v-if="!loggedIn"
          :to="{ path: '/login', query: { from: route.fullPath } }"
          class="link-line text-body"
        >
          登录
        </NuxtLink>
        <template v-if="!loggedIn"> 后不用每次填信息。</template>
      </p>
      <UiAppButton type="submit" :disabled="pending" class="group">
        {{ pending ? '提交中…' : '发表评论' }}
        <Icon
          name="lucide:arrow-right"
          class="size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
        />
      </UiAppButton>
    </div>
  </form>
</template>
