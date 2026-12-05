<script setup lang="ts">
import type { SocialLinkPublic } from '#shared/types/social'

import { socialsApi } from '~/api/socials'

/**
 * 文末作者署名。名字、简介、社交外链全部来自站点设置和 social_links 表，
 * 没有任何写死的文案。
 *
 * 不做成卡片盒子：上下两条线夹住，名字用毛笔落款 + 一方印 ——
 * 文章读完，像在纸末尾签了个名。
 */
const settings = useSettings()

const { data: socials } = useFetch<SocialLinkPublic[]>(socialsApi.path, {
  key: 'socials',
  default: () => [],
})

const name = computed(() => settings.value.authorName || settings.value.siteName)
const bio = computed(() => settings.value.authorBio)
</script>

<template>
  <aside
    v-if="name"
    class="grid grid-cols-1 gap-6 border-y border-[var(--line-strong)] py-8 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-8"
    aria-label="作者信息"
  >
    <div class="flex items-center gap-4">
      <SharedSealStamp size="size-14" />
      <div>
        <p class="eyebrow">作者 / Author</p>
        <p class="mt-1.5 font-hand text-[1.75rem] leading-none">{{ name }}</p>
      </div>
    </div>

    <div class="sm:border-l sm:border-[var(--line)] sm:pl-8">
      <p v-if="bio" class="text-[15px] leading-relaxed text-muted">{{ bio }}</p>
      <div v-if="socials.length" class="mt-4">
        <SharedSocialRow :items="socials" size="sm" />
      </div>
    </div>
  </aside>
</template>
