<script setup lang="ts">
const props = defineProps<{
  video: {
    id: number
    title: string
    description: string | null
    provider: 'bilibili' | 'youtube' | 'self'
    videoUrl: string
    thumbnail: string | null
    duration: number | null
  }
}>()

const playing = ref(false)
const src = computed(() => embedUrl(props.video.provider, props.video.videoUrl))
/** OSS 图才有的低清占位；外链缩略图返回 null，组件会退回墨面兜底 */
const coverBlur = computed(() => blurThumb(props.video.thumbnail))
</script>

<template>
  <!-- 和 PostCard 同一套结构：画面在上、字在下，不套卡片盒子 -->
  <article class="group flex h-full flex-col">
    <div class="relative aspect-video overflow-hidden rounded-[var(--radius-media)] bg-[var(--surface-ink)]">
      <template v-if="playing && src">
        <video
          v-if="video.provider === 'self'"
          :src="src"
          controls
          autoplay
          playsinline
          :poster="video.thumbnail ?? undefined"
          class="size-full object-contain"
        />
        <iframe
          v-else
          :src="src"
          :title="video.title"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture"
          allowfullscreen
          loading="lazy"
          referrerpolicy="strict-origin-when-cross-origin"
          class="size-full border-0"
        />
      </template>

      <button
        v-else
        type="button"
        :aria-label="`播放：${video.title}`"
        class="absolute inset-0 size-full"
        @click="playing = true"
      >
        <SharedCoverImage
          :src="video.thumbnail"
          :alt="video.title"
          sizes="100vw md:50vw"
          :blur-src="coverBlur"
          glyph=""
          tone="ink"
          class="size-full"
          img-class="group-hover:scale-[1.035]"
        />
        <span class="absolute inset-0 bg-black/15 transition-colors duration-500 group-hover:bg-black/30" />
        <!-- 播放键：纸色圆 + 墨色三角，悬停时圆变朱砂 —— 全站唯一一处「按钮变朱砂」以外的强调 -->
        <span class="absolute bottom-5 left-5 flex items-center gap-3">
          <span
            class="grid size-14 place-items-center rounded-full bg-[var(--color-paper)] text-[var(--color-slate-ink)] transition-[background-color,color,transform] duration-500 ease-[var(--ease-out-expo)] group-hover:scale-105 group-hover:bg-[var(--accent-bright)] group-hover:text-white"
          >
            <Icon name="lucide:play" class="size-5 translate-x-px" />
          </span>
          <span
            v-if="video.duration"
            class="font-mono text-xs tabular-nums tracking-[0.1em] text-white/90"
          >
            {{ formatDuration(video.duration) }}
          </span>
        </span>
      </button>
    </div>

    <div class="flex flex-1 flex-col pt-5">
      <p class="eyebrow">{{ PROVIDER_LABELS[video.provider] }}</p>
      <h3 class="mt-3 truncate font-serif text-[1.375rem] leading-snug">
        <span class="link-line">{{ video.title }}</span>
      </h3>
      <!-- 摘要固定两行高，和文章卡 / 项目卡一致 -->
      <p class="mt-3 line-clamp-2 min-h-[2lh] text-[15px] leading-relaxed text-muted">
        {{ video.description }}
      </p>
    </div>
  </article>
</template>
