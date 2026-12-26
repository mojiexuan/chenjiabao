<script setup lang="ts">
import { ALBUM_COVER_ASPECT } from '#shared/constants/media'

import { galleryApi, type GalleryIndex } from '~/api/gallery'

const { data } = usePageData(await useFetch<GalleryIndex>(galleryApi.path, { key: 'gallery' }))

const siteUrl = useSiteUrl()

useSiteSeo({
  title: '影像',
  description: '一些光影，一些日常。相册和随手拍都在这里。',
  path: '/gallery',
})

useJsonLd(() => ({
  '@context': 'https://schema.org',
  '@type': 'ImageGallery',
  name: '影像',
  url: `${siteUrl.value}/gallery`,
  image: (data.value?.photos ?? []).map((photo) => absoluteUrl(photo.url, siteUrl.value)),
}))
</script>

<template>
  <div>
    <SharedPageHeader
      eyebrow="Gallery"
      title="影像"
      description="一些光影，一些日常。点开看大图，方向键可以翻页。"
    />

    <div class="container-page space-y-28 pt-10 md:space-y-36">
      <section v-if="data?.albums.length">
        <SharedSectionHeading :index="1" eyebrow="Albums" title="相册" />
        <!--
          相册卡：图在上、字在下，和文章卡片同一套结构。
          不再把标题压在图上的黑色渐变里 —— 那样每张图底部都被盖掉一截。
        -->
        <MotionReveal
          selector="[data-album]"
          :stagger="0.1"
          class="grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3 lg:gap-x-10"
        >
          <NuxtLink
            v-for="(a, i) in data.albums"
            :key="a.id"
            data-album
            :to="`/gallery/${a.slug}`"
            class="gsap-reveal group block"
          >
            <span
              :class="[
                'relative block overflow-hidden rounded-[var(--radius-media)] bg-subtle',
                ALBUM_COVER_ASPECT,
              ]"
            >
              <NuxtImg
                v-if="a.coverImage"
                :src="a.coverImage"
                :alt="a.title"
                sizes="100vw md:33vw"
                class="size-full object-cover transition-transform duration-[1200ms] ease-[var(--ease-out-expo)] group-hover:scale-[1.035]"
              />
            </span>
            <span class="mt-5 flex items-baseline justify-between gap-4">
              <span class="font-serif text-[1.375rem] leading-snug">
                <span class="link-line">{{ a.title }}</span>
              </span>
              <span class="eyebrow shrink-0 tabular-nums">
                {{ pad2(i + 1) }} · {{ a.photoCount }} 张
              </span>
            </span>
          </NuxtLink>
        </MotionReveal>
      </section>

      <section v-if="data?.photos.length">
        <SharedSectionHeading :index="data?.albums.length ? 2 : 1" eyebrow="Recent" title="最近拍的" />
        <GalleryPhotoGrid :photos="data.photos" />
      </section>

      <SharedEmptyState
        v-else-if="!data?.albums.length"
        title="还没有照片"
        description="相机还在充电。"
        icon="lucide:image"
      />
    </div>
  </div>
</template>
