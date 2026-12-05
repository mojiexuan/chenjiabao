<script setup lang="ts">
definePageMeta({ middleware: 'auth' })

useHead({ title: '个人中心' })
useSeoMeta({ robots: 'noindex, nofollow' })

type Profile = {
  id: number
  email: string
  name: string
  avatar: string | null
  bio: string | null
  role: 'super_admin' | 'user'
  createdAt: string
  lastLoginAt: string | null
}

const toast = useToast()
const { refresh: refreshSession, isAdmin } = useAuth()

const { data: profile, refresh } = await useFetch<Profile>('/api/me', { key: 'me' })

const form = reactive({
  name: profile.value?.name ?? '',
  avatar: profile.value?.avatar ?? '',
  bio: profile.value?.bio ?? '',
})
const pending = ref(false)
const snapshot = ref(JSON.stringify(form))
const dirty = computed(() => JSON.stringify(form) !== snapshot.value)

const tab = ref<'profile' | 'comments' | 'devices'>('profile')

const uploading = ref(false)

/** 头像走 /api/me/avatar，不是后台那个 upload 接口 */
async function onPickAvatar(files: FileList | null) {
  const file = files?.[0]
  if (!file) return

  uploading.value = true
  try {
    const body = new FormData()
    body.append('file', file)
    const res = await $fetch<{ url: string }>('/api/me/avatar', { method: 'POST', body })
    form.avatar = res.url
    toast.success('头像已上传，别忘了保存')
  } catch (err) {
    toast.error(extractError(err, '上传失败'))
  } finally {
    uploading.value = false
  }
}

async function save() {
  pending.value = true
  try {
    await $fetch('/api/me', { method: 'PUT', body: { ...form } })
    snapshot.value = JSON.stringify(form)
    // 页头的头像和昵称来自会话，改完要重新拉一次
    await Promise.all([refreshSession(), refresh()])
    toast.success('资料已保存')
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  } finally {
    pending.value = false
  }
}

const inputCls = 'field'
const TABS = [
  { key: 'profile' as const, label: '我的资料' },
  { key: 'comments' as const, label: '我的评论' },
  { key: 'devices' as const, label: '登录设备' },
]
</script>

<template>
  <div>
    <SharedPageHeader eyebrow="账户 / Account" title="个人中心" description="管理你的昵称、头像、简介，以及登录设备。" />

    <!--
      和前台内页同一套 3/9 栅格：左 3 栏是页签（宽屏竖排、带编号，像目录），
      右 9 栏放内容。窄屏页签收成一排胶囊。
    -->
    <div class="container-page pb-24 md:pb-32">
      <div class="grid grid-cols-1 gap-x-8 gap-y-10 md:grid-cols-12">
        <nav aria-label="个人中心分区" class="md:col-span-3">
          <ul class="flex gap-1 overflow-x-auto md:sticky md:top-[calc(var(--header-h)+2rem)] md:mx-0 md:flex-col md:gap-0">
            <li v-for="(t, i) in TABS" :key="t.key" class="shrink-0">
              <button
                type="button"
                :aria-current="tab === t.key"
                :class="[
                  'flex w-full items-center gap-3 text-left text-sm transition-colors duration-300',
                  'max-md:h-9 max-md:rounded-full max-md:px-4',
                  'md:border-b md:border-[var(--line)] md:py-4 md:text-[15px]',
                  // 选中态拆成两个断点各写各的：.text-body 是自定义工具类，
                  // 层级顺序在 max-md:text-[…] 之后，混写会把墨底上的白字盖回墨色
                  tab === t.key
                    ? 'max-md:bg-[var(--fg)] max-md:text-[var(--bg)] md:text-[var(--fg)]'
                    : 'text-muted hover:text-[var(--fg)] max-md:hover:bg-subtle',
                ]"
                @click="tab = t.key"
              >
                <span class="index-num max-md:hidden">{{ pad2(i + 1) }}</span>
                <span class="md:flex-1">{{ t.label }}</span>
                <span
                  :class="[
                    'size-1.5 rounded-full bg-accent transition-transform duration-500 ease-[var(--ease-out-expo)] max-md:hidden',
                    tab === t.key ? 'scale-100' : 'scale-0',
                  ]"
                  aria-hidden="true"
                />
              </button>
            </li>
          </ul>
        </nav>

        <div class="min-w-0 md:col-span-9 lg:col-span-8">
        <MeProfileForm
          v-if="tab === 'profile'"
          v-model:name="form.name"
          v-model:avatar="form.avatar"
          v-model:bio="form.bio"
          :profile="profile ?? null"
          :is-admin="isAdmin"
          :pending="pending"
          :dirty="dirty"
          :uploading="uploading"
          :input-cls="inputCls"
          @save="save"
          @pick-avatar="onPickAvatar"
        />

        <MeCommentHistory v-else-if="tab === 'comments'" />

        <MeSessionList v-else />
        </div>
      </div>
    </div>
  </div>
</template>
