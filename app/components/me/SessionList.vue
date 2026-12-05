<script setup lang="ts">
/**
 * 登录设备列表。可以把其他设备单独下线 ——
 * Token 鉴权换掉密封 Cookie 就是为了能做到这件事。
 */
type Session = {
  id: number
  userAgent: string | null
  lastSeenAt: string
  expiresAt: string
  createdAt: string
  current: boolean
}

const toast = useToast()
const revoking = ref<number | null>(null)

const { data, refresh, status, error } = await useFetch<{ sessions: Session[] }>(
  '/api/me/sessions',
  { key: 'me-sessions' },
)

const sessions = computed(() => data.value?.sessions ?? [])
const others = computed(() => sessions.value.filter((s) => !s.current).length)

async function revoke(id: number) {
  revoking.value = id
  try {
    await $fetch(`/api/me/sessions/${id}`, { method: 'DELETE' })
    toast.success('该设备已下线')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '操作失败'))
  } finally {
    revoking.value = null
  }
}
</script>

<template>
  <section>
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 class="font-serif text-2xl">登录设备</h2>
        <p class="mt-2 text-sm text-muted">
          {{
            others > 0
              ? `除当前设备外还有 ${others} 处登录中，可以单独下线。`
              : '目前只有当前设备处于登录状态。'
          }}
        </p>
      </div>
      <button
        type="button"
        class="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--line-strong)] px-3.5 text-xs text-muted transition-colors hover:border-[var(--fg)] hover:text-body"
        @click="refresh()"
      >
        <Icon name="lucide:refresh-cw" :class="['size-3.5', status === 'pending' && 'animate-spin']" />
        刷新
      </button>
    </div>

    <p v-if="status === 'pending' && !sessions.length" class="ledger-empty" aria-busy="true">
      加载中…
    </p>

    <p
      v-else-if="error"
      role="alert"
      class="ledger-empty"
    >
      {{ extractError(error, '加载失败') }}
    </p>

    <ul v-else class="ledger">
      <li v-for="s in sessions" :key="s.id" class="flex items-center gap-4 py-4">
        <span class="grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-muted">
          <Icon :name="deviceIcon(s.userAgent)" class="size-[18px]" />
        </span>

        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
            <span class="truncate">{{ describeUserAgent(s.userAgent) }}</span>
            <span v-if="s.current" class="status status-ok">当前设备</span>
          </p>
          <p class="mt-1 flex flex-wrap gap-x-4 font-mono text-xs text-faint">
            <span>最近活动 {{ formatDate(s.lastSeenAt, 'M-d HH:mm') }}</span>
            <span class="meta-sep">{{ formatDate(s.expiresAt, 'M-d') }} 到期</span>
          </p>
        </div>

        <!-- 当前设备不给下线，要退出用页头的「退出登录」，语义更清楚 -->
        <button
          v-if="!s.current"
          type="button"
          :disabled="revoking === s.id"
          class="h-8 shrink-0 rounded-full border border-[var(--line-strong)] px-3.5 text-xs text-muted transition-colors hover:border-[var(--danger)] hover:text-[var(--danger)] disabled:opacity-50"
          @click="revoke(s.id)"
        >
          {{ revoking === s.id ? '处理中…' : '下线' }}
        </button>
        <span v-else class="w-[3.25rem] shrink-0 text-center text-xs text-faint" aria-hidden="true">—</span>
      </li>
    </ul>
  </section>
</template>
