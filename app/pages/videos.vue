<script setup lang="ts">
import type { VideoItem } from '#shared/types/video'

import { videosApi } from '~/api/videos'

const settings = useSettings()
const { data: videos } = await useFetch<VideoItem[]>(videosApi.path, {
  key: 'videos',
  default: () => [],
})

useSiteSeo({
  title: '视频',
  description: '记录过程，也记录结果。这里是我拍的和剪的。',
  path: '/videos',
})

useJsonLd(() => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  itemListElement: videos.value.map((v, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    item: {
      '@type': 'VideoObject',
      name: v.title,
      description: v.description || undefined,
      thumbnailUrl: v.thumbnail || undefined,
      uploadDate: v.publishedAt,
      embedUrl: v.videoUrl,
      publisher: { '@type': 'Person', name: settings.value.siteName },
    },
  })),
}))
</script>

<template>
  <div>
    <SharedPageHeader
      eyebrow="Video"
      title="视频"
      description="记录过程，也记录结果。有教程，也有随手拍。"
      :meta="videos.length ? `共 ${videos.length} 部` : undefined"
    />

    <div class="container-page pt-10">
      <SharedEmptyState
        v-if="!videos.length"
        title="还没有视频"
        description="正在剪，别急。"
        icon="lucide:video"
      />
      <MotionReveal
        v-else
        selector="[data-card]"
        :stagger="0.1"
        class="grid grid-cols-1 gap-x-10 gap-y-16 md:grid-cols-2"
      >
        <div v-for="v in videos" :key="v.id" data-card class="gsap-reveal">
          <VideosVideoCard :video="v" />
        </div>
      </MotionReveal>
    </div>
  </div>
</template>
