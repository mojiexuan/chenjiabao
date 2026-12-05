<script setup lang="ts">
const { user, loggedIn, isAdmin, logout } = useAuth()
const route = useRoute()
const open = ref(false)
const root = ref<HTMLElement | null>(null)

onClickOutside(root, () => (open.value = false))
onKeyStroke('Escape', () => (open.value = false))
watch(() => route.fullPath, () => (open.value = false))

/** 邮箱哈希决定头像配色，同一个人始终一致 */
const avatarHue = computed(() => {
  const email = user.value?.email ?? ''
  let h = 0
  for (let i = 0; i < email.length; i++) h = (h * 31 + email.charCodeAt(i)) | 0
  const hues = [12, 28, 42, 190, 210, 260, 320]
  return hues[Math.abs(h) % hues.length] ?? 28
})
</script>

<template>
  <NuxtLink
    v-if="!loggedIn"
    :to="{ path: '/login', query: route.path === '/login' ? {} : { from: route.fullPath } }"
    class="inline-flex h-9 items-center gap-1.5 rounded-full border border-hairline px-3 text-sm text-muted transition-colors hover:border-[var(--line-strong)] hover:text-body max-sm:w-9 max-sm:justify-center max-sm:px-0"
  >
    <Icon name="lucide:log-in" class="size-4" />
    <span class="max-sm:hidden">登录</span>
  </NuxtLink>

  <div v-else ref="root" class="relative">
    <button
      type="button"
      :aria-expanded="open"
      aria-haspopup="menu"
      :aria-label="`账号菜单：${user?.name}`"
      class="grid size-9 place-items-center overflow-hidden rounded-full text-sm font-medium text-white transition-transform hover:scale-105"
      :style="{ background: user?.avatar ? undefined : `hsl(${avatarHue} 55% 58%)` }"
      @click="open = !open"
    >
      <NuxtImg
        v-if="user?.avatar"
        :src="user.avatar"
        alt=""
        sizes="36px"
        class="size-full object-cover"
      />
      <template v-else>{{ user?.name?.slice(0, 1).toUpperCase() }}</template>
    </button>

    <Transition
      enter-from-class="opacity-0 translate-y-1"
      enter-active-class="transition duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
      leave-to-class="opacity-0"
      leave-active-class="transition duration-150"
    >
      <div
        v-if="open"
        role="menu"
        class="absolute right-0 top-12 w-60 overflow-hidden rounded-[var(--radius-panel)] border border-[var(--line-strong)] bg-page p-1.5"
      >
        <div class="mb-1.5 border-b border-hairline px-3 pb-3 pt-2.5">
          <p class="truncate font-serif text-base">{{ user?.name }}</p>
          <p class="mt-0.5 truncate font-mono text-xs text-faint">{{ user?.email }}</p>
          <p v-if="isAdmin" class="eyebrow mt-2 flex items-center gap-2 !text-accent">
            <span class="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            超级管理员
          </p>
        </div>

        <NuxtLink
          to="/me"
          role="menuitem"
          class="flex items-center gap-2.5 rounded-full px-3 py-2 text-sm text-muted transition-colors hover:bg-subtle hover:text-body"
        >
          <Icon name="lucide:user" class="size-4" />
          个人中心
        </NuxtLink>

        <NuxtLink
          v-if="isAdmin"
          to="/admin"
          role="menuitem"
          class="flex items-center gap-2.5 rounded-full px-3 py-2 text-sm text-muted transition-colors hover:bg-subtle hover:text-body"
        >
          <Icon name="lucide:layout-dashboard" class="size-4" />
          管理后台
        </NuxtLink>

        <button
          type="button"
          role="menuitem"
          class="flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-sm text-muted transition-colors hover:bg-subtle hover:text-[var(--danger)]"
          @click="logout()"
        >
          <Icon name="lucide:log-out" class="size-4" />
          退出登录
        </button>
      </div>
    </Transition>
  </div>
</template>
