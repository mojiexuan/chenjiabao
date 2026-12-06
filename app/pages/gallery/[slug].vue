<script setup lang="ts">
import { galleryApi, type GalleryAlbumDetail } from '~/api/gallery'

const route = useRoute()
const slug = computed(() => route.params.slug as string)

const { data: album } = await useFetch<GalleryAlbumDetail>(
  () => galleryApi.detailPath(slug.value),
  { key: () => `album:${slug.value}` },
)

const siteUrl = useSiteUrl()

if (!album.value) {
  throw createError({ statusCode: 404, statusMessage: '相册不存在', fatal: true })
}

useSiteSeo(() => ({
  title: album.value!.title,
  description: album.value!.description || `相册「${album.value!.title}」`,
  path: `/gallery/${slug.value}`,
  image: album.value!.coverImage,
}))

useJsonLd(() => ({
  '@context': 'https://schema.org',
  '@type': 'ImageGallery',
  name: album.value!.title,
  description: album.value!.description || undefined,
  url: `${siteUrl.value}/gallery/${slug.value}`,
  image: album.value!.photos.map((photo) => ({
    '@type': 'ImageObject',
    contentUrl: absoluteUrl(photo.url, siteUrl.value),
    name: photo.caption || undefined,
    width: photo.width,
    height: photo.height,
  })),
}))
</script>

<template>
  <div v-if="album">
    <div class="container-page pt-10 md:pt-14">
      <NuxtLink
        to="/gallery"
        class="group inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-faint transition-colors hover:text-body"
      >
        <Icon
          name="lucide:arrow-left"
          class="size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-x-1"
        />
        影像 / Gallery
      </NuxtLink>
    </div>

    <!-- 相册页和其他内页共用 PageHeader，不再单独画一块灰底 -->
    <SharedPageHeader
      eyebrow="Album"
      :title="album.title"
      :description="album.description"
      :meta="`${album.photos.length} 张照片`"
      class="!pt-8 md:!pt-12"
    />

    <div class="container-page pt-10">
      <SharedEmptyState v-if="!album.photos.length" title="这个相册还是空的" icon="lucide:image" />
      <GalleryPhotoGrid v-else :photos="album.photos" />
    </div>
  </div>
</template>
