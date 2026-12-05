<script setup lang="ts">
const commentsEnabled = defineModel<boolean>('commentsEnabled', { required: true })
const commentsRequireApproval = defineModel<boolean>('commentsRequireApproval', { required: true })
const linkApplyEnabled = defineModel<boolean>('linkApplyEnabled', { required: true })
</script>

<template>
  <section
    class="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-[var(--line-strong)] pt-8 first:border-t-0 first:pt-0 lg:grid-cols-12"
  >
    <header class="lg:col-span-3">
      <p class="index-num">04</p>
      <h2 class="mt-2 font-serif text-xl">功能开关</h2>
    </header>
    <div class="min-w-0 lg:col-span-9">
      <div class="ledger">
        <label
          class="flex cursor-pointer items-start gap-4 px-2 py-4 transition-colors hover:bg-subtle"
        >
          <input v-model="commentsEnabled" type="checkbox" class="mt-0.5 size-4 shrink-0" />
          <span>
            <span class="block text-[15px]">开放评论</span>
            <span class="field-hint">
              关掉后前台不显示评论框，接口也会拒绝新评论。已有评论仍然展示。
            </span>
          </span>
        </label>

        <label
          :class="[
            'flex items-start gap-4 px-2 py-4 transition-colors',
            commentsEnabled ? 'cursor-pointer hover:bg-subtle' : 'cursor-not-allowed opacity-50',
          ]"
        >
          <input
            v-model="commentsRequireApproval"
            type="checkbox"
            :disabled="!commentsEnabled"
            class="mt-0.5 size-4 shrink-0"
          />
          <span>
            <span class="block text-[15px]">评论需审核</span>
            <span class="field-hint">
              关掉后游客评论直接显示，不再进待审核列表。站长自己的评论一直免审核。
            </span>
          </span>
        </label>

        <label
          class="flex cursor-pointer items-start gap-4 px-2 py-4 transition-colors hover:bg-subtle"
        >
          <input v-model="linkApplyEnabled" type="checkbox" class="mt-0.5 size-4 shrink-0" />
          <span>
            <span class="block text-[15px]">开放友链申请</span>
            <span class="field-hint">关掉后友链页不显示申请表单，接口也会拒绝提交。</span>
          </span>
        </label>
      </div>
    </div>
  </section>
</template>
