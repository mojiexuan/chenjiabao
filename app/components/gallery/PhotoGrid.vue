<script setup lang="ts">
type Photo = {
  id: number
  url: string
  width: number
  height: number
  caption: string | null
  location: string | null
}

const props = defineProps<{ photos: Photo[] }>()

const active = ref<number | null>(null)
const root = ref<HTMLElement | null>(null)

useGsapContext(root, ({ self }) => {
  const items = self.querySelectorAll('[data-photo]')
  if (!items.length) return

  // batch 让同屏进入的图片一组一组动，比逐个触发更自然
  ScrollTrigger.batch(items, {
    start: 'top 92%',
    once: true,
    onEnter: (batch) =>
      gsap.fromTo(
        batch,
        { opacity: 0, y: 28, scale: 0.97 },
        { opacity: 1, y: 0, scale: 1, duration: 0.8, stagger: 0.08, ease: 'power3.out' },
      ),
  })
})
</script>

<template>
  <div>
    <div ref="root" class="columns-2 gap-3 md:columns-3 md:gap-5 [&>*]:mb-3 md:[&>*]:mb-5">
      <button
        v-for="(photo, i) in props.photos"
        :key="photo.id"
        data-photo
        type="button"
        :aria-label="photo.caption ? `查看：${photo.caption}` : `查看第 ${i + 1} 张照片`"
        class="group relative block w-full cursor-zoom break-inside-avoid overflow-hidden rounded-[var(--radius-media)] bg-subtle opacity-0"
        @click="active = i"
      >
        <NuxtImg
          :src="photo.url"
          :alt="photo.caption || `照片 ${i + 1}`"
          :width="photo.width"
          :height="photo.height"
          sizes="50vw md:33vw"
          class="h-auto w-full transition-transform duration-[1200ms] ease-[var(--ease-out-expo)] group-hover:scale-[1.035]"
        />
        <span
          class="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        />
        <span
          v-if="photo.caption"
          class="absolute inset-x-0 bottom-0 translate-y-2 p-4 text-left text-sm text-white opacity-0 transition-all duration-500 group-hover:translate-y-0 group-hover:opacity-100"
        >
          {{ photo.caption }}
        </span>
      </button>
    </div>

    <Teleport to="body">
      <GalleryPhotoLightbox
        v-if="active !== null"
        :photos="props.photos"
        :index="active"
        @close="active = null"
        @navigate="active = $event"
      />
    </Teleport>
  </div>
</template>
