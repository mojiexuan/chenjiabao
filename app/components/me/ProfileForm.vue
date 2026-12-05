<script setup lang="ts">
defineProps<{
  profile: {
    email: string
    role: string
    createdAt: string
    lastLoginAt: string | null
  } | null
  isAdmin: boolean
  pending: boolean
  dirty: boolean
  uploading: boolean
  inputCls: string
}>()

const emit = defineEmits<{ save: []; pickAvatar: [files: FileList | null] }>()

const name = defineModel<string>('name', { required: true })
const avatar = defineModel<string>('avatar', { required: true })
const bio = defineModel<string>('bio', { required: true })
</script>

<template>
  <form class="space-y-16" @submit.prevent="emit('save')">
    <section>
      <div class="flex flex-wrap items-start gap-x-10 gap-y-8">
        <div class="shrink-0">
          <p class="field-label">头像</p>
          <label class="group relative block cursor-pointer">
            <span
              class="grid size-24 place-items-center overflow-hidden rounded-full bg-subtle"
            >
              <NuxtImg
                v-if="avatar"
                :src="avatar"
                alt="当前头像"
                sizes="96px"
                class="size-full object-cover"
              />
              <Icon v-else name="lucide:user" class="size-7 text-faint" />
            </span>
            <span
              class="absolute inset-0 grid place-items-center rounded-full bg-[var(--fg)]/55 opacity-0 transition-opacity duration-300 group-focus-within:opacity-100 group-hover:opacity-100"
            >
              <Icon
                :name="uploading ? 'lucide:loader-2' : 'lucide:camera'"
                :class="['size-5 text-[var(--bg)]', uploading && 'animate-spin']"
              />
            </span>
            <input
              type="file"
              accept="image/*"
              class="sr-only"
              aria-label="上传头像"
              :disabled="uploading"
              @change="emit('pickAvatar', ($event.target as HTMLInputElement).files)"
            />
          </label>
          <button
            v-if="avatar"
            type="button"
            class="link-line mt-3 block text-xs text-faint transition-colors hover:text-[var(--danger)]"
            @click="avatar = ''"
          >
            移除
          </button>
        </div>

        <div class="min-w-64 flex-1 space-y-7">
          <label class="block">
            <span class="field-label">昵称 *</span>
            <input v-model="name" required maxlength="30" :class="inputCls" />
            <span class="field-hint">
              评论时显示的名字。已发布的评论保留当时的昵称，不会跟着改。
            </span>
          </label>

          <label class="block">
            <span class="field-label">简介</span>
            <textarea
              v-model="bio"
              rows="3"
              maxlength="200"
              placeholder="随便介绍下自己，200 字以内"
              class="field"
            />
          </label>
        </div>
      </div>

      <div class="mt-10 flex items-center gap-4">
        <UiAppButton type="submit" :disabled="pending || !dirty">
          <Icon name="lucide:save" class="size-4" />
          {{ pending ? '保存中…' : '保存资料' }}
        </UiAppButton>
        <p v-if="dirty" class="status status-wait">有未保存的修改</p>
      </div>
    </section>

    <section>
      <h2 class="eyebrow mb-4">账号信息</h2>
      <dl class="ledger text-sm">
        <div class="flex items-center justify-between gap-4 py-3.5">
          <dt class="text-muted">邮箱</dt>
          <dd class="truncate font-mono text-[13px]">{{ profile?.email }}</dd>
        </div>
        <div class="flex items-center justify-between gap-4 py-3.5">
          <dt class="text-muted">角色</dt>
          <dd>
            <span v-if="isAdmin" class="eyebrow inline-flex items-center gap-2 !text-accent">
              <span class="size-1.5 rounded-full bg-accent" aria-hidden="true" />
              超级管理员
            </span>
            <span v-else class="text-muted">普通用户</span>
          </dd>
        </div>
        <div class="flex items-center justify-between gap-4 py-3.5">
          <dt class="text-muted">注册时间</dt>
          <dd class="font-mono text-[13px] text-muted">{{ formatDate(profile?.createdAt) }}</dd>
        </div>
        <div v-if="profile?.lastLoginAt" class="flex items-center justify-between gap-4 py-3.5">
          <dt class="text-muted">上次登录</dt>
          <dd class="font-mono text-[13px] text-muted">{{ formatDate(profile.lastLoginAt, 'yyyy-MM-dd HH:mm') }}</dd>
        </div>
      </dl>
      <p class="field-hint !mt-4">
        邮箱是登录凭据，暂不支持修改。需要换邮箱的话直接用新邮箱登录会创建新账号。
      </p>
    </section>
  </form>
</template>
