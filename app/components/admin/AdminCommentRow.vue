<script setup lang="ts">
import type { AdminCommentRow } from '#shared/types/comment'
import {
  COMMENT_STATUS_CLASS,
  COMMENT_STATUS_LABELS,
} from '#shared/constants/comments'

const props = defineProps<{
  comment: AdminCommentRow
  selected: boolean
  replying: boolean
  replyText: string
  pending: boolean
}>()

const emit = defineEmits<{
  toggle: []
  approve: []
  spam: []
  toggleReply: []
  remove: []
  send: []
  'update:replyText': [string]
}>()

const reply = computed({
  get: () => props.replyText,
  set: (value: string) => emit('update:replyText', value),
})
</script>

<template>
  <li :class="['px-2 py-6 transition-colors md:px-3', selected && 'bg-subtle']">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex min-w-0 gap-3">
        <input
          type="checkbox"
          :checked="selected"
          :aria-label="`选择 ${comment.authorName} 的评论`"
          class="mt-1 size-4 shrink-0"
          @change="emit('toggle')"
        />
        <div class="min-w-0">
          <p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span class="font-medium">{{ comment.authorName }}</span>
            <span v-if="comment.isAuthor" class="eyebrow !text-accent">作者</span>
            <span :class="['status', COMMENT_STATUS_CLASS[comment.status]]">
              {{ COMMENT_STATUS_LABELS[comment.status] }}
            </span>
          </p>
          <p class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-faint">
            <span class="font-mono">{{ comment.authorEmail }}</span>
            <time class="meta-sep font-mono">
              {{ formatDate(comment.createdAt, 'yyyy-MM-dd HH:mm') }}
            </time>
            <a
              v-if="comment.postSlug"
              :href="`/posts/${comment.postSlug}#comments`"
              target="_blank"
              rel="noopener"
              class="meta-sep"
            >
              <span class="link-line hover:text-body">{{ comment.postTitle }}</span>
            </a>
          </p>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <UiAppButton
          v-if="comment.status !== 'approved'"
          size="sm"
          variant="secondary"
          @click="emit('approve')"
        >
          <Icon name="lucide:check" class="size-3.5" />
          通过
        </UiAppButton>
        <UiAppButton
          v-if="comment.status !== 'spam'"
          size="sm"
          variant="ghost"
          @click="emit('spam')"
        >
          标记垃圾
        </UiAppButton>
        <UiAppButton size="sm" variant="ghost" @click="emit('toggleReply')">
          <Icon name="lucide:reply" class="size-3.5" />
          回复
        </UiAppButton>
        <AdminDeleteButton icon-only @confirm="emit('remove')" />
      </div>
    </div>

    <p
      class="selectable mt-4 max-w-[42rem] whitespace-pre-wrap pl-7 text-[15px] leading-[1.85] text-muted"
    >
      {{ comment.content }}
    </p>

    <div v-if="replying" class="mt-5 flex items-end gap-3 pl-7">
      <textarea
        v-model="reply"
        rows="2"
        maxlength="2000"
        placeholder="以作者身份回复，免审核直接显示"
        class="field flex-1"
      />
      <UiAppButton :disabled="pending || !reply.trim()" @click="emit('send')">
        <Icon name="lucide:send" class="size-4" />
        发送
      </UiAppButton>
    </div>
  </li>
</template>
