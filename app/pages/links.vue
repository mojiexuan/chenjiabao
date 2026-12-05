<script setup lang="ts">
import type { FriendLinkPublic } from '#shared/types/link'

import { linksApi } from '~/api/links'

const settings = useSettings()
const { data: links } = await useFetch<FriendLinkPublic[]>(linksApi.path, {
  key: 'links',
  default: () => [],
})

useSiteSeo({
  title: '友链',
  description: '一些值得一逛的独立博客和个人站点。',
  path: '/links',
})
</script>

<template>
  <div>
    <SharedPageHeader
      eyebrow="Friends"
      title="友链"
      description="互联网上还有很多认真写东西的人，这些是我常逛的。"
      :meta="links.length ? `${links.length} 位邻居` : undefined"
    />

    <div class="container-page space-y-28 pt-10 md:space-y-36">
      <SharedEmptyState
        v-if="!links.length"
        title="还没有友链"
        description="等你来做第一个。"
        icon="lucide:users"
      />
      <!--
        名录式排版：三栏，每格只有一条顶线分隔。
        悬停时站名下划线画出、右上角箭头转正 —— 不再整卡上浮加彩色投影。
      -->
      <MotionReveal
        v-else
        selector="[data-link]"
        :stagger="0.06"
        class="grid grid-cols-1 gap-x-10 sm:grid-cols-2 lg:grid-cols-3"
      >
        <a
          v-for="l in links"
          :key="l.id"
          data-link
          :href="l.url"
          target="_blank"
          rel="noopener noreferrer"
          class="gsap-reveal group flex items-start gap-4 border-t border-hairline py-7"
        >
          <NuxtImg
            v-if="l.avatar"
            :src="l.avatar"
            alt=""
            width="48"
            height="48"
            class="size-12 shrink-0 rounded-full object-cover grayscale-[0.4] transition-[filter] duration-500 group-hover:grayscale-0"
          />
          <span
            v-else
            class="grid size-12 shrink-0 place-items-center rounded-full bg-subtle font-serif text-lg"
          >
            {{ l.name.slice(0, 1) }}
          </span>

          <div class="min-w-0 flex-1">
            <p class="flex items-start justify-between gap-3">
              <span class="truncate font-serif text-xl leading-snug">
                <span class="link-line">{{ l.name }}</span>
              </span>
              <Icon
                name="lucide:arrow-up-right"
                class="mt-1 size-4 shrink-0 text-faint transition-[color,transform] duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-45 group-hover:text-accent"
              />
            </p>
            <p v-if="l.description" class="mt-2 line-clamp-2 text-sm leading-relaxed text-muted">
              {{ l.description }}
            </p>
          </div>
        </a>
      </MotionReveal>

      <LinksLinkApplyForm v-if="settings.linkApplyEnabled" />
    </div>
  </div>
</template>
