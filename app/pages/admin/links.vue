<script setup lang="ts">
import type { AdminFriendLinkRow } from '#shared/types/link'

import { adminLinksApi } from '~/api/admin/links'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '友链管理 · 管理后台' })

const toast = useToast()
const { data: links, refresh, status: fetchStatus } = useFetch<AdminFriendLinkRow[]>(
  adminLinksApi.path,
  {
    key: 'admin-links',
    default: () => [],
  },
)

const creating = ref(false)
const pending = ref(false)
const form = reactive({ name: '', url: '', avatar: '', description: '', order: 0 })

const inputCls =
  'field'

const pendingLinks = computed(() => links.value.filter((l) => l.status === 'pending'))
const otherLinks = computed(() => links.value.filter((l) => l.status !== 'pending'))

async function create() {
  pending.value = true
  try {
    await adminLinksApi.create({ ...form })
    toast.success('已添加')
    Object.assign(form, { name: '', url: '', avatar: '', description: '', order: 0 })
    creating.value = false
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '添加失败'))
  } finally {
    pending.value = false
  }
}

async function setStatus(id: number, status: 'approved' | 'rejected' | 'pending') {
  try {
    await adminLinksApi.setStatus(id, status)
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '操作失败'))
  }
}

async function remove(id: number) {
  try {
    await adminLinksApi.remove(id)
    toast.success('已删除')
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}

const STATUS_CLASS = { pending: 'status-wait', approved: 'status-ok', rejected: 'status-bad' } as const

const STATUS_LABELS = { pending: '待审核', approved: '已通过', rejected: '已拒绝' } as const
</script>

<template>
  <div>
    <AdminPageTitle title="友链管理" description="访客提交的申请会先进待审核">
      <template #action>
        <UiAppButton @click="creating = true">
          <Icon name="lucide:plus" class="size-4" />
          手动添加
        </UiAppButton>
      </template>
    </AdminPageTitle>

    <div v-if="creating" class="panel mb-10">
      <div class="mb-6 flex items-center justify-between">
        <p class="eyebrow">手动添加友链（直接通过审核）</p>
        <button type="button" class="icon-btn" aria-label="取消" @click="creating = false">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>

      <form class="space-y-6" @submit.prevent="create">
        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <label class="block">
            <span class="field-label">站点名称 *</span>
            <input v-model="form.name" required maxlength="100" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">站点地址 *</span>
            <input v-model="form.url" type="url" required :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">头像地址</span>
            <input v-model="form.avatar" type="url" :class="inputCls" />
          </label>
          <label class="block">
            <span class="field-label">排序</span>
            <input v-model.number="form.order" type="number" min="0" :class="inputCls" />
          </label>
        </div>
        <label class="block">
          <span class="field-label">一句话介绍</span>
          <input v-model="form.description" maxlength="300" :class="inputCls" />
        </label>
        <UiAppButton type="submit" size="sm" :disabled="pending">
          <Icon name="lucide:save" class="size-4" />
          {{ pending ? '添加中…' : '添加' }}
        </UiAppButton>
      </form>
    </div>

    <section v-if="pendingLinks.length" class="mb-14">
      <h2 class="eyebrow mb-3 flex items-center gap-2 !text-accent">
        <span class="size-1.5 rounded-full bg-accent" />
        待审核 · {{ pad2(pendingLinks.length) }}
      </h2>
      <ul class="ledger">
        <li v-for="l in pendingLinks" :key="l.id" class="px-2 py-5 md:px-3">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="font-serif text-lg">{{ l.name }}</p>
              <a
                :href="l.url"
                target="_blank"
                rel="nofollow noopener"
                class="link-line mt-1 inline-block max-w-full truncate font-mono text-xs text-muted hover:text-body"
              >
                {{ l.url }}
              </a>
              <p v-if="l.description" class="mt-1.5 text-sm text-muted">{{ l.description }}</p>
              <p v-if="l.contactEmail" class="mt-1 font-mono text-xs text-faint">{{ l.contactEmail }}</p>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <UiAppButton size="sm" @click="setStatus(l.id, 'approved')">
                <Icon name="lucide:check" class="size-3.5" />
                通过
              </UiAppButton>
              <UiAppButton size="sm" variant="ghost" @click="setStatus(l.id, 'rejected')">
                拒绝
              </UiAppButton>
              <AdminDeleteButton icon-only @confirm="remove(l.id)" />
            </div>
          </div>
        </li>
      </ul>
    </section>

    <AdminSkeleton v-if="fetchStatus === 'pending' && !links.length" :rows="4" />

    <div
      v-else-if="!otherLinks.length && !pendingLinks.length"
      class="ledger-empty"
    >
      还没有友链
    </div>

    <ul
      v-if="otherLinks.length"
      class="ledger"
    >
      <li v-for="l in otherLinks" :key="l.id" class="flex items-center gap-4 px-2 py-4 md:px-3">
        <NuxtImg
          v-if="l.avatar"
          :src="l.avatar"
          alt=""
          width="40"
          height="40"
          class="size-10 shrink-0 rounded-full object-cover"
        />
        <span
          v-else
          class="grid size-10 shrink-0 place-items-center rounded-full bg-manilla font-serif"
        >
          {{ l.name.slice(0, 1) }}
        </span>

        <div class="min-w-0 flex-1">
          <p class="truncate text-sm">{{ l.name }}</p>
          <a
            :href="l.url"
            target="_blank"
            rel="nofollow noopener"
            class="mt-0.5 block truncate font-mono text-xs text-faint transition-colors hover:text-body"
          >
            {{ l.url }}
          </a>
        </div>

        <button
          type="button"
          :class="['status h-8 rounded-full px-3 transition-colors hover:bg-subtle', STATUS_CLASS[l.status]]"
          :title="l.status === 'approved' ? '点击改为拒绝' : '点击通过'"
          @click="setStatus(l.id, l.status === 'approved' ? 'rejected' : 'approved')"
        >
          {{ STATUS_LABELS[l.status] }}
        </button>
        <AdminDeleteButton icon-only @confirm="remove(l.id)" />
      </li>
    </ul>
  </div>
</template>
