<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '仪表盘 · 管理后台' })

// 与侧栏角标共用同一份请求（同 key），进后台只打一次接口
const { stats: data, refreshStats } = useAdminShell()
const { user } = useAuth()

/** 数据没到之前不渲染数字 —— 显示 0 会被当成真实数据 */
const loading = computed(() => !data.value)

const greeting = computed(() => {
  const h = new Date().getHours()
  const part = h < 6 ? '凌晨好' : h < 12 ? '早上好' : h < 14 ? '中午好' : h < 18 ? '下午好' : '晚上好'
  const name = user.value?.name
  return name ? `${part}，${name}` : part
})

const cards = computed(() => {
  const d = data.value
  return [
    {
      label: '文章',
      value: d?.posts.published ?? 0,
      trend: d?.trends.posts,
      trendLabel: `近 7 日 +${d?.trends.weeklyPosts ?? 0}`,
      to: '/admin/posts',
      foot: `${d?.posts.draft ?? 0} 篇草稿`,
    },
    {
      label: '评论',
      value: d?.comments.approved ?? 0,
      trend: d?.trends.comments,
      trendLabel: `近 7 日 +${d?.trends.weeklyComments ?? 0}`,
      to: '/admin/comments',
      foot: `${d?.comments.pending ?? 0} 条待审`,
    },
    { label: '阅读', value: d?.views ?? 0, trend: undefined, trendLabel: undefined, to: undefined, foot: '累计浏览量' },
    {
      label: '用户',
      value: d?.users.total ?? 0,
      trend: d?.trends.users,
      trendLabel: `近 7 日 +${d?.trends.weeklyUsers ?? 0}`,
      to: '/admin/users',
      foot: `${d?.users.admin ?? 0} 位超管`,
    },
  ]
})
</script>

<template>
  <div>
    <AdminPageTitle :title="greeting" eyebrow="概览 / Overview" description="站点全貌与最近动向">
      <template #action>
        <UiAppButton variant="secondary" size="md" @click="refreshStats()">
          <Icon name="lucide:refresh-cw" class="size-3.5" />
          刷新
        </UiAppButton>
        <UiAppButton to="/admin/posts/new">
          <Icon name="lucide:pen-line" class="size-4" />
          写文章
        </UiAppButton>
      </template>
    </AdminPageTitle>

    <AdminSkeleton v-if="loading" variant="cards" />

    <!--
      四格数字：没有卡片框，上下两条强线夹住，格间一条发丝竖线 ——
      像报表的表头行，一眼扫过去就是四个数。
    -->
    <!-- 贴住标题下那条强线：标题的 border-b 就是栅格的顶线，再画一条会成双线 -->
    <div v-else class="-mt-10 grid grid-cols-2 border-b border-[var(--line-strong)] md:-mt-12 lg:grid-cols-4">
      <AdminStatCard
        v-for="(c, i) in cards"
        :key="c.label"
        :label="c.label"
        :value="c.value"
        :trend="c.trend"
        :trend-label="c.trendLabel"
        :to="c.to"
        :class="[
          i % 2 === 1 && 'border-l border-hairline pl-5',
          i >= 2 && 'max-lg:border-t max-lg:border-[var(--line)]',
          i === 2 && 'lg:border-l lg:border-[var(--line)]',
          i > 0 ? 'lg:pl-6' : '',
          'pr-5',
        ]"
      >
        <p class="mt-1.5 text-xs text-faint">{{ c.foot }}</p>
      </AdminStatCard>
    </div>

    <!-- 待处理：一行朱砂提示，不再整块染色 -->
    <div
      v-if="(data?.comments.pending ?? 0) > 0 || (data?.links.pending ?? 0) > 0"
      class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-hairline pb-6"
    >
      <p class="eyebrow flex items-center gap-2 !text-accent">
        <span class="relative flex size-2" aria-hidden="true">
          <span class="absolute inset-0 animate-ping rounded-full bg-accent opacity-60 motion-reduce:hidden" />
          <span class="relative size-2 rounded-full bg-accent" />
        </span>
        待处理
      </p>
      <NuxtLink
        v-if="(data?.comments.pending ?? 0) > 0"
        to="/admin/comments?status=pending"
        class="group inline-flex items-center gap-2 text-sm"
      >
        <span class="link-line">{{ data!.comments.pending }} 条评论待审核</span>
        <Icon
          name="lucide:arrow-right"
          class="size-3.5 text-faint transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
        />
      </NuxtLink>
      <NuxtLink
        v-if="(data?.links.pending ?? 0) > 0"
        to="/admin/links"
        class="group inline-flex items-center gap-2 text-sm"
      >
        <span class="link-line">{{ data!.links.pending }} 个友链申请</span>
        <Icon
          name="lucide:arrow-right"
          class="size-3.5 text-faint transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
        />
      </NuxtLink>
    </div>

    <div v-if="!loading" class="mt-16 grid grid-cols-1 gap-x-12 gap-y-16 lg:grid-cols-2">
      <!-- 最受欢迎 -->
      <section>
        <h2 class="mb-5 flex items-baseline justify-between">
          <span class="font-serif text-xl">最受欢迎</span>
          <span class="eyebrow">Top · 阅读</span>
        </h2>
        <ol v-if="data?.topPosts.length" class="ledger">
          <li v-for="(p, i) in data.topPosts" :key="p.id">
            <NuxtLink
              :to="`/posts/${p.slug}`"
              target="_blank"
              class="group grid grid-cols-[2rem_1fr_auto] items-baseline gap-3 py-4"
            >
              <span class="font-mono text-xs text-faint tabular-nums">{{ pad2(i + 1) }}</span>
              <span class="min-w-0 truncate text-sm">
                <span class="link-line">{{ p.title }}</span>
              </span>
              <span class="font-mono text-xs tabular-nums text-muted">
                {{ p.views.toLocaleString('zh-CN') }}
              </span>
            </NuxtLink>
          </li>
        </ol>
        <p v-else class="ledger-empty">还没有阅读数据</p>
      </section>

      <!-- 最近用户 -->
      <section>
        <h2 class="mb-5 flex items-baseline justify-between">
          <span class="font-serif text-xl">最近用户</span>
          <span class="eyebrow">Newcomers</span>
        </h2>
        <ul v-if="data?.recentUsers.length" class="ledger">
          <li v-for="u in data.recentUsers" :key="u.id">
            <NuxtLink
              :to="`/admin/users?search=${encodeURIComponent(u.email)}`"
              class="group flex items-center gap-3 py-3"
            >
              <SharedAvatar :name="u.name" :src="u.avatar" />
              <span class="flex min-w-0 flex-1 items-center gap-2 text-sm">
                <span class="link-line truncate">{{ u.name }}</span>
                <span v-if="u.role === 'super_admin'" class="eyebrow !text-accent">超管</span>
              </span>
              <span class="font-mono text-xs tabular-nums text-faint">
                {{ formatDate(u.createdAt, 'MM.dd HH:mm') }}
              </span>
            </NuxtLink>
          </li>
        </ul>
        <p v-else class="ledger-empty">还没有用户注册</p>
      </section>
    </div>

    <!-- 最近编辑 -->
    <section v-if="!loading" class="mt-16">
      <h2 class="mb-5 flex items-baseline justify-between">
        <span class="font-serif text-xl">最近编辑</span>
        <NuxtLink to="/admin/posts" class="link-line eyebrow">全部文章</NuxtLink>
      </h2>

      <div v-if="!data?.recent.length" class="ledger-empty">
        <p>还没有内容，从写第一篇文章开始。</p>
        <UiAppButton to="/admin/posts/new" size="sm" class="mt-5">写文章</UiAppButton>
      </div>

      <ul v-else class="ledger">
        <li v-for="p in data.recent" :key="p.id">
          <NuxtLink
            :to="`/admin/posts/${p.id}`"
            class="group grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 py-4 sm:grid-cols-[1fr_9rem_6rem]"
          >
            <span class="min-w-0 truncate font-serif text-[1.0625rem]">
              <span class="link-line">{{ p.title }}</span>
            </span>
            <span class="font-mono text-xs tabular-nums text-faint max-sm:order-3 max-sm:col-span-2">
              {{ formatDate(p.updatedAt, 'yyyy.MM.dd HH:mm') }}
            </span>
            <span
              :class="['status justify-self-end', p.status === 'published' ? 'status-ok' : 'status-off']"
            >
              {{ p.status === 'published' ? '已发布' : '草稿' }}
            </span>
          </NuxtLink>
        </li>
      </ul>
    </section>
  </div>
</template>
