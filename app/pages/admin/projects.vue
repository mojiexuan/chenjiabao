<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '项目 · 管理后台' })

type Project = {
  id: number
  name: string
  description: string | null
  url: string
  repoUrl: string | null
  coverImage: string | null
  techStack: string | null
  year: number | null
  featured: boolean
  visible: boolean
  order: number
}

const toast = useToast()
const { data: projects, refresh, status: fetchStatus } = useFetch('/api/admin/projects', {
  key: 'admin-projects',
  default: () => [] as Project[],
})

const editing = ref<number | 'new' | null>(null)
const pending = ref(false)

const blank = () => ({
  name: '',
  description: '',
  url: '',
  repoUrl: '',
  coverImage: '',
  techStack: '',
  year: new Date().getFullYear() as number | null,
  featured: false,
  visible: true,
  order: 0,
})
const form = reactive(blank())

function startNew() {
  Object.assign(form, blank())
  editing.value = 'new'
}

function startEdit(p: Project) {
  Object.assign(form, {
    name: p.name,
    description: p.description ?? '',
    url: p.url,
    repoUrl: p.repoUrl ?? '',
    coverImage: p.coverImage ?? '',
    techStack: p.techStack ?? '',
    year: p.year,
    featured: p.featured,
    visible: p.visible,
    order: p.order,
  })
  editing.value = p.id
}

async function save() {
  pending.value = true
  // 年份输入框清空后 v-model.number 给的是空串，服务端要的是 null
  const body = { ...form, year: typeof form.year === 'number' ? form.year : null }
  try {
    if (editing.value === 'new') {
      await $fetch('/api/admin/projects', { method: 'POST', body })
      toast.success('已添加')
    } else {
      await $fetch(`/api/admin/projects/${editing.value}`, { method: 'PUT', body })
      toast.success('已更新')
    }
    editing.value = null
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '保存失败'))
  } finally {
    pending.value = false
  }
}

async function remove(id: number) {
  try {
    await $fetch(`/api/admin/projects/${id}`, { method: 'DELETE' })
    toast.success('已删除')
    if (editing.value === id) editing.value = null
    await refresh()
  } catch (err) {
    toast.error(extractError(err, '删除失败'))
  }
}

/** 列表里只显示域名，完整地址放 title 里 */
function host(url: string) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
</script>

<template>
  <div>
    <AdminPageTitle title="项目" description="自己做的外部项目，显示在前台「项目」页，精选的会上首页">
      <template #action>
        <UiAppButton @click="startNew">
          <Icon name="lucide:plus" class="size-4" />
          添加项目
        </UiAppButton>
      </template>
    </AdminPageTitle>

    <div v-if="editing !== null" class="panel mb-10">
      <div class="mb-6 flex items-center justify-between">
        <p class="eyebrow">{{ editing === 'new' ? '添加项目' : '编辑项目' }}</p>
        <button type="button" class="icon-btn" aria-label="取消" @click="editing = null">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </div>

      <form class="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_18rem]" @submit.prevent="save">
        <div class="space-y-6">
          <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <label class="block">
              <span class="field-label">项目名 *</span>
              <input v-model="form.name" required maxlength="100" class="field" />
            </label>
            <label class="block">
              <span class="field-label">年份</span>
              <input
                v-model.number="form.year"
                type="number"
                min="1990"
                max="2100"
                inputmode="numeric"
                class="field"
              />
            </label>
            <label class="block sm:col-span-2">
              <span class="field-label">访问地址 *</span>
              <input
                v-model="form.url"
                type="url"
                required
                placeholder="https://example.com"
                class="field"
              />
            </label>
            <label class="block sm:col-span-2">
              <span class="field-label">源码地址</span>
              <input
                v-model="form.repoUrl"
                type="url"
                placeholder="https://github.com/yourname/project"
                class="field"
              />
              <span class="field-hint">不开源就留空，前台不显示源码入口。</span>
            </label>
          </div>

          <label class="block">
            <span class="field-label">一句话简介</span>
            <textarea v-model="form.description" rows="3" maxlength="300" class="field" />
          </label>

          <label class="block">
            <span class="field-label">技术栈</span>
            <input v-model="form.techStack" placeholder="Nuxt, PostgreSQL, Redis" class="field" />
            <span class="field-hint">用逗号或顿号分隔，最多 8 个。</span>
          </label>

          <div class="flex flex-wrap items-end gap-x-8 gap-y-4">
            <label class="block w-28">
              <span class="field-label">排序</span>
              <input v-model.number="form.order" type="number" min="0" class="field" />
            </label>
            <label class="flex h-12 items-center gap-2.5 text-sm">
              <input v-model="form.featured" type="checkbox" class="size-4" />
              精选（上首页）
            </label>
            <label class="flex h-12 items-center gap-2.5 text-sm">
              <input v-model="form.visible" type="checkbox" class="size-4" />
              前台显示
            </label>
          </div>

          <UiAppButton type="submit" size="sm" :disabled="pending">
            <Icon :name="pending ? 'lucide:loader-2' : 'lucide:save'" :class="['size-4', pending && 'animate-spin']" />
            {{ pending ? '保存中…' : editing === 'new' ? '添加' : '保存修改' }}
          </UiAppButton>
        </div>

        <AdminImagePicker v-model="form.coverImage" label="封面图（4:3）" aspect="aspect-[4/3]" />
      </form>
    </div>

    <AdminSkeleton v-if="fetchStatus === 'pending' && !projects.length" :rows="4" />

    <div v-else-if="!projects.length" class="ledger-empty">还没有项目</div>

    <ul v-else class="ledger">
      <li
        v-for="p in projects"
        :key="p.id"
        :class="[
          'flex flex-wrap items-center gap-x-4 gap-y-2 px-2 py-4 sm:flex-nowrap md:px-3',
          editing === p.id && 'bg-subtle',
        ]"
      >
        <span
          class="relative grid aspect-[4/3] w-16 shrink-0 place-items-center overflow-hidden rounded-[var(--radius-media)] bg-subtle"
        >
          <NuxtImg
            v-if="p.coverImage"
            :src="p.coverImage"
            alt=""
            sizes="64px"
            class="size-full object-cover"
          />
          <span v-else class="font-serif text-xl text-faint" aria-hidden="true">{{ p.name.slice(0, 1) }}</span>
        </span>

        <div class="min-w-0 flex-1 max-sm:basis-[calc(100%-5rem)]">
          <p class="flex items-center gap-2 truncate font-serif text-base">
            {{ p.name }}
            <Icon
              v-if="p.featured"
              name="lucide:star"
              class="size-3.5 shrink-0 fill-current text-accent"
              aria-label="精选"
            />
          </p>
          <div class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-faint">
            <span v-if="p.year" class="tabular-nums">{{ p.year }}</span>
            <a
              :href="p.url"
              :title="p.url"
              target="_blank"
              rel="noopener noreferrer"
              class="truncate transition-colors hover:text-body"
            >
              {{ host(p.url) }}
            </a>
            <span v-if="p.techStack" class="truncate font-sans max-md:hidden">{{ p.techStack }}</span>
          </div>
        </div>

        <span :class="['status max-sm:ml-auto', p.visible ? 'status-ok' : 'status-off']">
          {{ p.visible ? '显示中' : '已隐藏' }}
        </span>

        <button
          type="button"
          class="link-line shrink-0 text-xs text-muted hover:text-body"
          @click="startEdit(p)"
        >
          编辑
        </button>
        <AdminDeleteButton icon-only @confirm="remove(p.id)" />
      </li>
    </ul>
  </div>
</template>
