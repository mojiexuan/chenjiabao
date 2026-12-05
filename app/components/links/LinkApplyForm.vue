<script setup lang="ts">
const toast = useToast()
const open = ref(false)
const pending = ref(false)

const form = reactive({
  name: '',
  url: '',
  avatar: '',
  description: '',
  contactEmail: '',
  nickname: '',
})

/* 下划线输入框，和评论表单同一套 */
const inputCls =
  'h-11 w-full border-b border-[var(--line-strong)] bg-transparent text-[15px] outline-none transition-colors placeholder:text-faint focus:border-[var(--fg)]'
const labelCls = 'eyebrow block'

async function submit() {
  pending.value = true
  try {
    const res = await $fetch<{ message?: string }>('/api/links', {
      method: 'POST',
      body: { ...form },
    })
    toast.success(res.message ?? '提交成功')
    Object.assign(form, {
      name: '',
      url: '',
      avatar: '',
      description: '',
      contactEmail: '',
      nickname: '',
    })
    open.value = false
  } catch (err) {
    toast.error(extractError(err, '提交失败，稍后再试'))
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <!--
    友链申请：左边一句邀请（大号宋体），右边表单或按钮。
    收起态不画虚线框 —— 一条深色顶线 + 大字就足够成为一个区块。
  -->
  <section class="grid grid-cols-1 gap-10 border-t border-[var(--line-strong)] pt-8 md:grid-cols-12">
    <div class="md:col-span-5">
      <p class="eyebrow">交换 / Exchange</p>
      <p class="mt-4 font-serif text-3xl leading-snug md:text-4xl">想交换友链？</p>
      <p class="mt-4 max-w-sm text-[15px] leading-relaxed text-muted">
        欢迎独立博客和个人站点。填个表单，我看到就会回。
      </p>
      <UiAppButton v-if="!open" class="group mt-8" @click="open = true">
        申请友链
        <Icon
          name="lucide:arrow-right"
          class="size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
        />
      </UiAppButton>
    </div>

    <form v-if="open" class="relative md:col-span-7" @submit.prevent="submit">
      <div class="absolute left-[-9999px]" aria-hidden="true">
        <input v-model="form.nickname" type="text" tabindex="-1" autocomplete="off" />
      </div>

      <div class="grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-2">
        <label class="block">
          <span :class="labelCls">站点名称 *</span>
          <input v-model="form.name" required maxlength="50" placeholder="我的博客" :class="inputCls" />
        </label>
        <label class="block">
          <span :class="labelCls">站点地址 *</span>
          <input
            v-model="form.url"
            type="url"
            required
            placeholder="https://example.com"
            :class="inputCls"
          />
        </label>
        <label class="block">
          <span :class="labelCls">头像地址</span>
          <input
            v-model="form.avatar"
            type="url"
            placeholder="https://example.com/avatar.png"
            :class="inputCls"
          />
        </label>
        <label class="block">
          <span :class="labelCls">联系邮箱 *</span>
          <input
            v-model="form.contactEmail"
            type="email"
            required
            placeholder="you@example.com"
            autocomplete="email"
            :class="inputCls"
          />
        </label>
        <label class="block sm:col-span-2">
          <span :class="labelCls">一句话介绍 *</span>
          <input
            v-model="form.description"
            required
            maxlength="120"
            placeholder="用一句话介绍你的站点"
            :class="inputCls"
          />
        </label>
      </div>

      <div class="mt-9 flex items-center gap-3">
        <UiAppButton type="submit" :disabled="pending">
          {{ pending ? '提交中…' : '提交申请' }}
        </UiAppButton>
        <UiAppButton variant="ghost" @click="open = false">取消</UiAppButton>
      </div>
    </form>
  </section>
</template>
