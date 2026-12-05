<script setup lang="ts">
import { homeApi, type HomePayload } from '~/api/home'

const settings = useSettings()
const siteUrl = useSiteUrl()

const { data } = await useFetch<HomePayload>(homeApi.path, { key: 'home' })

useSiteSeo({
  title: `${settings.value.siteName} · 个人站点`,
  description: settings.value.siteDescription,
  path: '/',
})

// 首页标题自带站名，别让 app.vue 的模板再追加一次
useHead({ titleTemplate: '%s' })

// 站点级结构化数据，帮搜索引擎理解站内搜索入口
useJsonLd({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: settings.value.siteName,
  url: siteUrl.value,
  description: settings.value.siteDescription,
  inLanguage: 'zh-CN',
  author: {
    '@type': 'Person',
    name: settings.value.authorName || settings.value.siteName,
    url: `${siteUrl.value}/about`,
  },
  potentialAction: {
    '@type': 'SearchAction',
    target: `${siteUrl.value}/posts?q={search_term_string}`,
    'query-input': 'required name=search_term_string',
  },
})

const stats = computed(() => [
  { label: '文章', value: data.value?.stats.posts ?? 0 },
  { label: '视频', value: data.value?.stats.videos ?? 0 },
  { label: '照片', value: data.value?.stats.photos ?? 0 },
  { label: '阅读', value: data.value?.stats.views ?? 0 },
])

/** 精选：第一篇做大图主角，其余排在右侧一列 */
const lead = computed(() => data.value?.showcase[0])
const rest = computed(() => data.value?.showcase.slice(1, 3) ?? [])
</script>

<template>
  <div>
    <!-- 口号取自后台的站点描述，格言和引言也来自后台 -->
    <HomeHeroSection
      :tagline="settings.siteDescription"
      :motto="settings.heroMotto"
      :intro="settings.heroIntro"
      :note="settings.authorName"
    />

    <div class="container-page">
      <MotionReveal>
        <HomeStatsGrid :items="stats" />
      </MotionReveal>
    </div>

    <!-- ---------- 01 精选：不对称两栏，主次分明 ---------- -->
    <section v-if="lead" class="container-page pt-28 md:pt-40">
      <SharedSectionHeading
        :index="1"
        eyebrow="Featured"
        title="精选文章"
        description="花了些时间打磨的几篇，值得一读。"
        to="/posts"
      />
      <MotionReveal
        selector="[data-card]"
        :stagger="0.12"
        class="grid grid-cols-1 gap-x-10 gap-y-14 md:grid-cols-12"
      >
        <div data-card class="gsap-reveal md:col-span-7">
          <SharedPostCard :post="lead" priority large />
        </div>
        <!-- 次要的一列往下错开一点，打破两栏齐顶的呆板 -->
        <div v-if="rest.length" class="flex flex-col gap-14 md:col-span-5 md:pt-24">
          <div v-for="post in rest" :key="post.id" data-card class="gsap-reveal">
            <SharedPostCard :post="post" />
          </div>
        </div>
      </MotionReveal>
    </section>

    <!-- ---------- 02 最近：目录式列表 ---------- -->
    <section v-if="data?.recent.length" class="container-page pt-28 md:pt-40">
      <SharedSectionHeading :index="2" eyebrow="Recent" title="最近更新" to="/posts" />
      <MotionReveal selector="[data-row]" :stagger="0.08">
        <HomePostIndex :items="data.recent" />
      </MotionReveal>
    </section>

    <!-- ---------- 03 项目：后台勾了「精选」的才上首页 ---------- -->
    <section v-if="data?.projects.length" class="container-page pt-28 md:pt-40">
      <SharedSectionHeading
        :index="3"
        eyebrow="Projects"
        title="在做的东西"
        description="工作之外的一些小项目，点进去就是它们自己的地方。"
        to="/projects"
      />
      <MotionReveal
        selector="[data-card]"
        :stagger="0.08"
        class="grid grid-cols-1 gap-x-8 gap-y-16 md:grid-cols-2 lg:grid-cols-3 lg:gap-x-10"
      >
        <div v-for="p in data.projects" :key="p.id" data-card class="gsap-reveal">
          <ProjectsProjectCard :project="p" />
        </div>
      </MotionReveal>
    </section>

    <!-- ---------- 主题：大字号词条，像书的索引页。编号跟着前面有几节走 ---------- -->
    <section v-if="data?.categories.length" class="container-page pt-28 md:pt-40">
      <SharedSectionHeading :index="data.projects.length ? 4 : 3" eyebrow="Topics" title="按主题浏览" />
      <MotionReveal selector="[data-chip]" :stagger="0.06" class="flex flex-wrap items-baseline gap-x-10 gap-y-6 md:gap-x-16">
        <NuxtLink
          v-for="c in data.categories"
          :key="c.id"
          data-chip
          :to="`/categories/${c.slug}`"
          class="gsap-reveal group inline-flex items-start gap-2"
        >
          <span
            class="font-serif text-[clamp(2.75rem,7vw,5.5rem)] leading-none transition-colors duration-500 group-hover:text-accent"
          >
            {{ c.name }}
          </span>
          <sup class="eyebrow mt-2 tabular-nums">{{ pad2(c.postCount) }}</sup>
        </NuxtLink>
      </MotionReveal>
    </section>
  </div>
</template>
