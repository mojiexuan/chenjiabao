<script setup lang="ts">
import { NAV_ITEMS } from '#shared/constants/site'
import type { SocialLinkPublic } from '#shared/types/social'

import { socialsApi } from '~/api/socials'

const settings = useSettings()
const year = new Date().getFullYear()

const { data: socials } = await useFetch<SocialLinkPublic[]>(socialsApi.path, {
  key: 'footer-socials',
  default: () => [],
})

const SUBSCRIBE = [
  { href: '/rss.xml', label: 'RSS' },
  { href: '/feed.json', label: 'JSON Feed' },
  { href: '/sitemap.xml', label: '站点地图' },
]

/** 邮箱单独拎出来做页脚的大号行动点，没配就不显示 */
const mail = computed(() => socials.value.find((s) => s.url.startsWith('mailto:')))

/** 没填链接时按备案号自动拼官方查询页，见 policeQueryUrl */
const policeHref = computed(() =>
  policeQueryUrl(settings.value.policeNumber, settings.value.policeUrl),
)

const tagline = computed(() =>
  (settings.value.footerTagline || settings.value.siteDescription)
    .split(/(?<=[，。、；：！？])/)
    .filter(Boolean),
)
</script>

<template>
  <!--
    页脚是全站唯一的深色区块：墨色底把页面「收住」，
    和上面的纸色形成一次明确的明暗切换。暗色模式下反过来用更深的墨。
  -->
  <footer class="relative mt-32 overflow-hidden bg-[var(--surface-ink)] text-[var(--surface-ink-fg)]">
    <div class="container-page pt-20 md:pt-28">
      <div class="grid grid-cols-1 gap-14 md:grid-cols-12">
        <div class="md:col-span-6">
          <p class="eyebrow !text-[var(--surface-ink-fg-3)]">联系 / Contact</p>
          <p class="mt-6 max-w-md font-serif text-3xl leading-snug md:text-4xl">
            <!-- 按短句 nowrap，断行只落在标点处 -->
            <span v-for="(c, i) in tagline" :key="i" class="whitespace-nowrap">{{ c }}</span>
          </p>
          <a
            v-if="mail"
            :href="mail.url"
            class="group mt-10 inline-flex items-center gap-3 text-lg"
          >
            <span class="link-line">{{ mail.url.replace('mailto:', '') }}</span>
            <Icon
              name="lucide:arrow-up-right"
              class="size-5 text-[var(--accent-bright)] transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            />
          </a>
        </div>

        <nav aria-label="页脚导航" class="grid grid-cols-2 gap-10 text-sm md:col-span-5 md:col-start-8 md:grid-cols-3">
          <div>
            <p class="eyebrow mb-5 !text-[var(--surface-ink-fg-3)]">内容</p>
            <ul class="space-y-3">
              <li v-for="i in NAV_ITEMS" :key="i.to">
                <NuxtLink :to="i.to" class="link-line text-[var(--surface-ink-fg-2)] transition-colors hover:text-[var(--surface-ink-fg)]">
                  {{ i.label }}
                </NuxtLink>
              </li>
            </ul>
          </div>
          <div>
            <p class="eyebrow mb-5 !text-[var(--surface-ink-fg-3)]">订阅</p>
            <ul class="space-y-3">
              <li v-for="s in SUBSCRIBE" :key="s.href">
                <a :href="s.href" class="link-line text-[var(--surface-ink-fg-2)] transition-colors hover:text-[var(--surface-ink-fg)]">
                  {{ s.label }}
                </a>
              </li>
            </ul>
          </div>
          <div v-if="socials.length">
            <p class="eyebrow mb-5 !text-[var(--surface-ink-fg-3)]">别处</p>
            <ul class="space-y-3">
              <li v-for="s in socials" :key="s.id">
                <a
                  :href="s.url"
                  target="_blank"
                  rel="me noopener noreferrer"
                  class="link-line text-[var(--surface-ink-fg-2)] transition-colors hover:text-[var(--surface-ink-fg)]"
                >
                  {{ s.label }}
                </a>
              </li>
            </ul>
          </div>
        </nav>
      </div>

      <!--
        超大站名做页脚的视觉锚点，字号跟着视口走 —— 像印在纸边的落款，不是一行普通的版权信息。
        悬停交互在 FooterBrand 里。
      -->
      <LayoutFooterBrand :text="settings.siteName" />

      <div
        class="flex flex-col gap-3 border-t border-[var(--surface-ink-line)] py-7 text-xs text-[var(--surface-ink-fg-3)] sm:flex-row sm:items-center sm:justify-between"
      >
        <p>© {{ year }} {{ settings.siteName }}</p>

        <div class="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <a
            v-if="settings.icpNumber"
            :href="settings.icpUrl || 'https://beian.miit.gov.cn/'"
            target="_blank"
            rel="noopener noreferrer nofollow"
            class="transition-colors hover:text-[var(--surface-ink-fg)]"
          >
            {{ settings.icpNumber }}
          </a>
          <!-- 公安备案抽不出编号、也没填链接时只显示文本，不给空 href 的链接 -->
          <a
            v-if="settings.policeNumber && policeHref"
            :href="policeHref"
            target="_blank"
            rel="noopener noreferrer nofollow"
            class="inline-flex items-center gap-1.5 transition-colors hover:text-[var(--surface-ink-fg)]"
          >
            <Icon name="lucide:shield-check" class="size-3.5" aria-hidden="true" />
            {{ settings.policeNumber }}
          </a>
          <p v-else-if="settings.policeNumber">{{ settings.policeNumber }}</p>
          <p v-if="settings.footerText">{{ settings.footerText }}</p>
        </div>
      </div>
    </div>
  </footer>
</template>
