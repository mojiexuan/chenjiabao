<script setup lang="ts">
import type { CommentNode } from './types'

const props = withDefaults(
  defineProps<{
    node: CommentNode
    postId: number
    replyingId: number | null
    /** 0 = 顶层，1 = 回复。不会再深 —— 建树时已经把更深的拉平到第 1 层 */
    depth?: 0 | 1
  }>(),
  { depth: 0 },
)

const emit = defineEmits<{ reply: [id: number | null]; submitted: [] }>()

const settings = useSettings()
const isReplying = computed(() => props.replyingId === props.node.id)

/*
 * 头像底色：从邮箱哈希里取，同一个人始终一致。
 * 只在大地色系里取（赭、陶、苔、靛、灰紫），饱和度压低 ——
 * 原来的高饱和彩色头像在宣纸底上太跳，像一排贴纸。
 */
const AVATAR_TONES = ['#a0643f', '#7d6a4f', '#5f6f52', '#4f6273', '#6d5a6e', '#8a5a4a']
const avatarBg = computed(() => {
  const idx = parseInt(props.node.emailHash.slice(0, 4), 16) % AVATAR_TONES.length
  return AVATAR_TONES[idx] ?? AVATAR_TONES[0]
})
</script>

<template>
  <li :class="depth > 0 ? 'ml-3 border-l border-hairline pl-5 sm:ml-[1.125rem] sm:pl-7' : 'py-8'">
    <article :class="depth > 0 ? 'py-4' : undefined">
      <div class="flex items-start justify-between gap-4">
        <div class="flex items-center gap-3">
          <span
            aria-hidden="true"
            :class="[
              'grid shrink-0 place-items-center rounded-full font-serif text-white',
              depth > 0 ? 'size-8 text-[13px]' : 'size-9 text-sm',
            ]"
            :style="{ background: avatarBg }"
          >
            {{ node.authorName.slice(0, 1).toUpperCase() }}
          </span>
          <div>
            <p class="flex items-center gap-2 text-[15px] font-medium">
              <a
                v-if="node.authorWebsite"
                :href="node.authorWebsite"
                target="_blank"
                rel="nofollow noopener noreferrer"
                class="link-line"
              >
                {{ node.authorName }}
              </a>
              <span v-else>{{ node.authorName }}</span>
              <!-- 作者标识：一个小朱印，比彩色胶囊标签安静 -->
              <span
                v-if="node.isAuthor"
                class="inline-grid h-[18px] place-items-center rounded-[3px] bg-[var(--accent-bright)] px-1 font-serif text-[11px] leading-none text-[var(--color-paper)]"
              >
                作者
              </span>
            </p>
            <time :datetime="node.createdAt" class="eyebrow mt-0.5 block">
              {{ formatDate(node.createdAt, 'yyyy.MM.dd HH:mm') }}
            </time>
          </div>
        </div>

        <button
          v-if="settings.commentsEnabled"
          type="button"
          :aria-expanded="isReplying"
          class="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs text-faint transition-colors hover:bg-subtle hover:text-body"
          @click="emit('reply', isReplying ? null : node.id)"
        >
          <Icon name="lucide:corner-down-right" class="size-3.5" />
          {{ isReplying ? '收起' : '回复' }}
        </button>
      </div>

      <!--
        内容和昵称左对齐（缩进到头像右侧），不顶到头像下面 ——
        这样一列头像形成视觉锚点，内容是另一列。
      -->
      <div :class="depth > 0 ? 'pl-11' : 'pl-12'">
        <!--
          第三层及更深的评论被拉平到第二层，用这行交代它在回复谁。
          没有它的话，拉平后读者看不出对话关系。
        -->
        <p v-if="node.replyToName" class="mt-3 text-xs text-faint">
          回复 <span class="text-body">@{{ node.replyToName }}</span>
        </p>

        <p
          :class="[
            'selectable whitespace-pre-wrap leading-[1.85] text-body',
            node.replyToName ? 'mt-1.5' : 'mt-3',
            depth > 0 ? 'text-[15px]' : 'text-base',
          ]"
        >
          {{ node.content }}
        </p>
      </div>
    </article>

    <div v-if="isReplying" :class="['mt-5', depth > 0 ? 'pl-11' : 'pl-12']">
      <CommentsCommentForm
        :post-id="postId"
        :parent-id="node.id"
        :reply-to="node.authorName"
        @cancel="emit('reply', null)"
        @submitted="emit('submitted')"
      />
    </div>

    <!-- 只渲染到第二层。depth 恒为 1，更深的层级建树时已拉平进这个列表 -->
    <ul v-if="depth === 0 && node.replies.length" class="mt-4">
      <CommentsCommentItem
        v-for="child in node.replies"
        :key="child.id"
        :node="child"
        :post-id="postId"
        :replying-id="replyingId"
        :depth="1"
        @reply="emit('reply', $event)"
        @submitted="emit('submitted')"
      />
    </ul>
  </li>
</template>
