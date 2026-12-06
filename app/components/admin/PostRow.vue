<script setup lang="ts">
/** 文章列表的一行。抽出来是因为列表页和后续可能的「分类下文章」共用同一行样式 */
type Row = {
  id: number
  title: string
  slug: string
  status: 'draft' | 'published'
  featured: boolean
  views: number
  publishedAt: string | null
  categoryName: string | null
  categoryColor: string | null
}

const props = defineProps<{ post: Row; selected?: boolean }>()

const emit = defineEmits<{
  toggleSelect: []
  toggleField: [field: 'status' | 'featured']
  remove: []
}>()

const statusLabel = computed(() => (props.post.status === 'published' ? '已发布' : '草稿'))
</script>

<template>
  <li
    :class="[
      // 窄屏折成两行：标题独占一行，操作按钮挪到第二行右侧，不再把标题挤成三个字
      'flex flex-wrap items-center gap-x-3 gap-y-2 px-2 py-4 transition-colors sm:flex-nowrap md:gap-x-4 md:px-3',
      selected && 'bg-subtle',
    ]"
  >
    <input
      type="checkbox"
      :checked="selected"
      :aria-label="`选择 ${post.title}`"
      class="size-4 shrink-0"
      @change="emit('toggleSelect')"
    />

    <div class="min-w-0 flex-1 max-sm:basis-[calc(100%-1.75rem)]">
      <NuxtLink
        :to="`/admin/posts/${post.id}`"
        class="block truncate font-serif text-base transition-colors hover:text-accent"
      >
        {{ post.title }}
      </NuxtLink>
      <div class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-faint">
        <span v-if="post.categoryName" class="inline-flex items-center gap-1.5 font-sans">
          <span class="size-1.5 rounded-full" :style="{ background: post.categoryColor ?? 'var(--fg-3)' }" />
          {{ post.categoryName }}
        </span>
        <span>{{ post.publishedAt ? formatDate(post.publishedAt, 'yyyy-MM-dd') : '未发布' }}</span>
        <span class="inline-flex items-center gap-1">
          <Icon name="lucide:eye" class="size-3" />
          {{ post.views }}
        </span>
        <!-- slug 在窄屏没什么用，还挤掉标题的空间 -->
        <span class="truncate font-mono max-sm:hidden">/{{ post.slug }}</span>
      </div>
    </div>

    <button
      type="button"
      :title="post.featured ? '取消精选' : '设为精选'"
      :aria-label="post.featured ? '取消精选' : '设为精选'"
      :aria-pressed="post.featured"
      :class="[
        'icon-btn',
        'max-sm:ml-auto',
        post.featured && '!text-accent',
      ]"
      @click="emit('toggleField', 'featured')"
    >
      <!-- star-off 是带斜杠的图标，读起来像「已禁用」而不是「未精选」，
           所以两态都用同一个 star，靠颜色和填充区分 -->
      <Icon
        name="lucide:star"
        :class="['size-4', post.featured && 'fill-current']"
      />
    </button>

    <button
      type="button"
      :title="`切换为${post.status === 'published' ? '草稿' : '发布'}`"
      :class="[
        'status capsule capsule--xs w-20 justify-center transition-colors hover:bg-subtle hover:text-body',
        post.status === 'published' ? 'status-ok' : 'status-off',
      ]"
      @click="emit('toggleField', 'status')"
    >
      {{ statusLabel }}
    </button>

    <a
      v-if="post.status === 'published'"
      :href="`/posts/${post.slug}`"
      target="_blank"
      rel="noopener"
      :aria-label="`在新标签页查看 ${post.title}`"
      class="icon-btn max-md:hidden"
    >
      <Icon name="lucide:external-link" class="size-3.5" />
    </a>
    <!-- 草稿没有前台链接，留同宽空位，状态列才能上下对齐 -->
    <span v-else class="size-8 shrink-0 max-md:hidden" aria-hidden="true" />

    <AdminDeleteButton icon-only @confirm="emit('remove')" />
  </li>
</template>
