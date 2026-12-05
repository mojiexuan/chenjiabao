<script setup lang="ts">
import type { ProjectListItem } from '#shared/types/project'

import { projectsApi } from '~/api/projects'

const settings = useSettings()
const siteUrl = useSiteUrl()
const { data: projects } = await useFetch<ProjectListItem[]>(projectsApi.path, {
  key: 'projects',
  default: () => [],
})

useSiteSeo({
  title: '项目',
  description: '工作之外做的一些东西：工具、实验和还在长的小项目。',
  path: '/projects',
})

useJsonLd(() => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  url: `${siteUrl.value}/projects`,
  itemListElement: projects.value.map((p, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    item: {
      '@type': 'CreativeWork',
      name: p.name,
      url: p.url,
      description: p.description || undefined,
      image: p.coverImage || undefined,
      dateCreated: p.year ? String(p.year) : undefined,
      keywords: p.techStack || undefined,
      author: { '@type': 'Person', name: settings.value.authorName || settings.value.siteName },
    },
  })),
}))
</script>

<template>
  <div>
    <SharedPageHeader
      eyebrow="Projects"
      title="项目"
      description="工作之外做的一些东西。有的已经在跑，有的还在长。"
      :meta="projects.length ? `共 ${projects.length} 个` : undefined"
    />

    <div class="container-page pt-10">
      <SharedEmptyState
        v-if="!projects.length"
        title="还没有项目"
        description="手上这个还没做完，做完就挂上来。"
        icon="lucide:boxes"
      />
      <MotionReveal
        v-else
        selector="[data-card]"
        :stagger="0.08"
        class="grid grid-cols-1 gap-x-8 gap-y-16 md:grid-cols-2 lg:grid-cols-3 lg:gap-x-10"
      >
        <div v-for="(p, i) in projects" :key="p.id" data-card class="gsap-reveal">
          <ProjectsProjectCard :project="p" :priority="i < 3" />
        </div>
      </MotionReveal>
    </div>
  </div>
</template>
