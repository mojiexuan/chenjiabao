<script setup lang="ts">
import type { SiteSettings } from '#shared/utils/settings'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '站点设置 · 管理后台' })

const toast = useToast()
const settingsState = useSettings()

const { data, refresh } = await useFetch<SiteSettings>('/api/admin/settings', {
  key: 'admin-settings',
})

const form = reactive<SiteSettings>({ ...SETTING_DEFAULTS, ...(data.value ?? {}) })
const pending = ref(false)
// 用序列化快照比对，避免逐字段写 watch
const snapshot = ref(JSON.stringify(form))
const dirty = computed(() => JSON.stringify(form) !== snapshot.value)

const inputCls =
  'field'
const areaCls =
  'field'

async function save() {
  pending.value = true
  try {
    await $fetch('/api/admin/settings', { method: 'PUT', body: { ...form } })
    snapshot.value = JSON.stringify(form)
    // 后台自身的页头、标题也用同一份设置，存完立刻同步
    settingsState.value = pickPublicSettings({ ...form })
    toast.success('设置已保存')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  } finally {
    pending.value = false
  }
}

function reset() {
  Object.assign(form, JSON.parse(snapshot.value) as SiteSettings)
}

// 有未保存改动时离开页面给个提示
onBeforeRouteLeave(() => {
  if (!dirty.value) return true
  return confirm('有未保存的修改，确定离开吗？')
})
</script>

<template>
  <div>
    <AdminPageTitle title="站点设置" description="站点信息、备案号、功能开关和统计代码">
      <template #action>
        <div class="flex items-center gap-2">
          <button
            v-if="dirty"
            type="button"
            class="h-10 rounded-full px-4 text-sm text-muted transition-colors hover:bg-subtle hover:text-body"
            @click="reset"
          >
            放弃修改
          </button>
          <UiAppButton :disabled="pending || !dirty" @click="save">
            <Icon name="lucide:save" class="size-4" />
            {{ pending ? '保存中…' : '保存设置' }}
          </UiAppButton>
        </div>
      </template>
    </AdminPageTitle>

    <form class="space-y-14 pb-4" @submit.prevent="save">
      <!-- 基本信息 -->
      <section class="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-[var(--line-strong)] pt-8 first:border-t-0 first:pt-0 lg:grid-cols-12">
        <header class="lg:col-span-3">
          <p class="index-num">01</p>
          <h2 class="mt-2 font-serif text-xl">基本信息</h2>
        </header>
        <div class="min-w-0 lg:col-span-9">

        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <label class="block">
            <span class="field-label">站点名称 *</span>
            <input v-model="form.siteName" required maxlength="60" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">作者名</span>
            <input
              v-model="form.authorName"
              maxlength="60"
              placeholder="留空则用站点名称"
              :class="inputCls"
            />
          </label>
        </div>

        <label class="mt-6 block">
          <span class="field-label">站点描述</span>
          <textarea v-model="form.siteDescription" rows="2" maxlength="300" :class="areaCls" />
          <span class="field-hint">
            用于首页口号、RSS 简介，以及没有单独设置描述的页面的 meta description。
            页脚那段单独在下面「页脚标语」里配。
          </span>
        </label>

        <label class="mt-6 block">
          <span class="field-label">作者简介</span>
          <textarea
            v-model="form.authorBio"
            rows="3"
            maxlength="500"
            placeholder="留空则用站点描述。显示在关于页顶部。"
            :class="areaCls"
          />
        </label>

        <div class="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
          <label class="block">
            <span class="field-label">站点地址</span>
            <input
              v-model="form.siteUrl"
              type="url"
              placeholder="https://example.com"
              :class="inputCls"
            />
            <span class="field-hint">
              canonical、RSS、站点地图都用它。留空则用环境变量 NUXT_PUBLIC_SITE_URL。
            </span>
          </label>
          <label class="block">
            <span class="field-label">关键词</span>
            <input
              v-model="form.siteKeywords"
              maxlength="300"
              placeholder="逗号分隔，如：前端,Nuxt,摄影"
              :class="inputCls"
            />
          </label>
        </div>
        </div>
      </section>

      <!-- 分享图 -->
      <section class="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-[var(--line-strong)] pt-8 first:border-t-0 first:pt-0 lg:grid-cols-12">
        <header class="lg:col-span-3">
          <p class="index-num">02</p>
          <h2 class="mt-2 font-serif text-xl">分享图</h2>
        </header>
        <div class="min-w-0 lg:col-span-9">
        <p class="mb-6 text-sm text-muted">
          文章没设置自己的 OG 图时用这张。建议 1200×630。留空则回退到 /og-default.png。
        </p>
        <div class="max-w-md">
          <AdminImagePicker v-model="form.defaultOgImage" label="默认 OG 图" />
        </div>
        </div>
      </section>

      <!-- 页脚与备案 -->
      <section class="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-[var(--line-strong)] pt-8 first:border-t-0 first:pt-0 lg:grid-cols-12">
        <header class="lg:col-span-3">
          <p class="index-num">03</p>
          <h2 class="mt-2 font-serif text-xl">页脚与备案</h2>
        </header>
        <div class="min-w-0 lg:col-span-9">

        <label class="mb-6 block">
          <span class="field-label">页脚标语</span>
          <textarea
            v-model="form.footerTagline"
            rows="2"
            maxlength="300"
            placeholder="留空则用站点描述"
            :class="areaCls"
          />
          <span class="field-hint">
            显示在页脚站点名下方。和首页口号分开，可以写一句想留给读者的话。
          </span>
        </label>

        <label class="block">
          <span class="field-label">页脚附加文字</span>
          <input
            v-model="form.footerText"
            maxlength="200"
            placeholder="用 Nuxt 与 GSAP 构建"
            :class="inputCls"
          />
        </label>

        <div class="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
          <label class="block">
            <span class="field-label">ICP 备案号</span>
            <input
              v-model="form.icpNumber"
              maxlength="60"
              placeholder="京ICP备12345678号-1"
              :class="inputCls"
            />
          </label>
          <label class="block">
            <span class="field-label">ICP 查询链接</span>
            <input v-model="form.icpUrl" type="url" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">公安备案号</span>
            <input
              v-model="form.policeNumber"
              maxlength="60"
              placeholder="京公网安备 11010802000000号"
              :class="inputCls"
            />
          </label>
          <label class="block">
            <span class="field-label">公安备案链接</span>
            <input
              v-model="form.policeUrl"
              type="url"
              :placeholder="policeQueryUrl(form.policeNumber) || '留空则按备案号自动生成'"
              :class="inputCls"
            />
          </label>
        </div>
        <p class="field-hint">
          备案号留空就不显示，两条互相独立。公安备案链接留空时，会按备案号里的编号自动指向官方查询页。
        </p>
        </div>
      </section>

      <!-- 功能开关 -->
      <section class="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-[var(--line-strong)] pt-8 first:border-t-0 first:pt-0 lg:grid-cols-12">
        <header class="lg:col-span-3">
          <p class="index-num">04</p>
          <h2 class="mt-2 font-serif text-xl">功能开关</h2>
        </header>
        <div class="min-w-0 lg:col-span-9">

        <div class="ledger">
          <label
            class="flex cursor-pointer items-start gap-4 px-2 py-4 transition-colors hover:bg-subtle"
          >
            <input
              v-model="form.commentsEnabled"
              type="checkbox"
              class="mt-0.5 size-4 shrink-0"
            />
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
              form.commentsEnabled
                ? 'cursor-pointer hover:bg-subtle'
                : 'cursor-not-allowed opacity-50',
            ]"
          >
            <input
              v-model="form.commentsRequireApproval"
              type="checkbox"
              :disabled="!form.commentsEnabled"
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
            <input
              v-model="form.linkApplyEnabled"
              type="checkbox"
              class="mt-0.5 size-4 shrink-0"
            />
            <span>
              <span class="block text-[15px]">开放友链申请</span>
              <span class="field-hint">
                关掉后友链页不显示申请表单，接口也会拒绝提交。
              </span>
            </span>
          </label>
        </div>
        </div>
      </section>

      <!-- 通知与统计 -->
      <section class="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-[var(--line-strong)] pt-8 first:border-t-0 first:pt-0 lg:grid-cols-12">
        <header class="lg:col-span-3">
          <p class="index-num">05</p>
          <h2 class="mt-2 font-serif text-xl">通知与统计</h2>
        </header>
        <div class="min-w-0 lg:col-span-9">

        <label class="block max-w-md">
          <span class="field-label">通知邮箱</span>
          <input
            v-model="form.notifyEmail"
            type="email"
            placeholder="留空则用环境变量 NOTIFY_EMAIL"
            :class="inputCls"
          />
          <span class="field-hint">新评论和友链申请会发到这个邮箱。</span>
        </label>

        <label class="mt-6 block">
          <span class="field-label">统计代码</span>
          <textarea
            v-model="form.analyticsScript"
            rows="5"
            maxlength="4000"
            spellcheck="false"
            placeholder="粘贴统计服务给的 <script> 片段"
            :class="[areaCls, 'font-mono text-xs']"
          />
        </label>

        <div
          role="note"
          class="mt-4 flex gap-3 border-l-2 border-[var(--warn)] py-1 pl-4 text-xs leading-relaxed text-muted"
        >
          <Icon name="lucide:shield-alert" class="mt-0.5 size-4 shrink-0 text-[var(--warn)]" />
          <p>
            这段内容会原样插入每个前台页面，在所有访客的浏览器里执行。
            只粘贴你信得过的来源给的代码 —— 一段恶意脚本能读取访客 Cookie、篡改页面。
            后台页面不注入。
          </p>
        </div>
        </div>
      </section>
    </form>
  </div>
</template>
