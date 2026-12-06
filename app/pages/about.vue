<script setup lang="ts">
import { socialsApi } from '~/api/socials'
import { timelineApi } from '~/api/timeline'
import { toolboxApi } from '~/api/toolbox'
import type { TimelineEntry } from '#shared/types/timeline'
import type { SocialLinkPublic } from '#shared/types/social'
import type { ToolboxCategory } from '#shared/types/toolbox'

const settings = useSettings()
const siteUrl = useSiteUrl()
// 作者名没单独配就用站点名
const authorName = computed(() => settings.value.authorName || settings.value.siteName)
const aboutDescription = computed(
  () => settings.value.aboutIntro || settings.value.authorBio,
)
const prefaceParagraphs = computed(() =>
  settings.value.aboutPreface
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean),
)

const { data: socials } = await useFetch<SocialLinkPublic[]>(socialsApi.path, {
  key: 'about-socials',
  default: () => [],
})

const { data: timeline } = await useFetch<TimelineEntry[]>(timelineApi.path, {
  key: 'about-timeline',
  default: () => [],
})

const { data: toolbox } = await useFetch<ToolboxCategory[]>(toolboxApi.path, {
  key: 'about-toolbox',
  default: () => [],
})

useSiteSeo({
  title: '关于',
  description: aboutDescription.value,
  path: '/about',
})

useJsonLd(() => ({
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: authorName.value,
  url: siteUrl.value,
  description: aboutDescription.value,
  sameAs: socials.value.map((s) => s.url).filter((url) => /^https?:\/\//.test(url)),
  email: socials.value.find((s) => s.url.startsWith('mailto:'))?.url.replace(/^mailto:/, ''),
}))


</script><template>
  <div>
    <SharedPageHeader
      eyebrow="About"
      title="关于我"
      :description="aboutDescription"
    />

    <div class="container-page space-y-28 pt-10 md:space-y-36">
      <!--
        自述：左 3 栏放署名（毛笔落款 + 印），右侧正文。
        首段做导语放大，读起来像一本书的扉页。
      -->
      <section
        v-if="prefaceParagraphs.length"
        class="grid grid-cols-1 gap-10 md:grid-cols-12"
      >
        <aside class="flex items-center gap-4 md:col-span-3 md:flex-col md:items-start">
          <SharedSealStamp size="size-16" />
          <div>
            <p class="eyebrow">自述 / Preface</p>
            <p class="mt-2 font-hand text-3xl leading-none">{{ authorName }}</p>
          </div>
        </aside>
        <MotionReveal class="prose md:col-span-8 lg:col-span-7">
          <p v-for="(paragraph, index) in prefaceParagraphs" :key="index">
            {{ paragraph }}
          </p>
        </MotionReveal>
      </section>

      <!-- 工具：分类和条目都来自后台，空分类不下发 -->
      <section v-if="toolbox.length">
        <SharedSectionHeading :index="1" eyebrow="Toolbox" title="在用的工具" />
        <MotionReveal
          selector="[data-group]"
          :stagger="0.08"
          class="grid grid-cols-2 gap-x-6 gap-y-12 sm:gap-x-10 lg:grid-cols-4"
        >
          <!-- 每栏自带一条顶线，断点变化时不用重算哪几栏要竖线 -->
          <div
            v-for="(group, i) in toolbox"
            :key="group.id"
            data-group
            class="gsap-reveal border-t border-[var(--line-strong)] pt-6"
          >
            <p class="eyebrow">{{ pad2(i + 1) }} · {{ group.name }}</p>
            <ul class="mt-5 space-y-2.5">
              <li v-for="tool in group.tools" :key="tool.id" class="font-serif text-xl">
                {{ tool.name }}
              </li>
            </ul>
          </div>
        </MotionReveal>
      </section>

      <!-- 节点：年份做大字放左边，像年表 -->
      <section v-if="timeline.length">
        <SharedSectionHeading
          :index="toolbox.length ? 2 : 1"
          eyebrow="Timeline"
          title="一些节点"
        />
        <MotionReveal selector="[data-item]" :stagger="0.1">
          <ol class="border-t border-[var(--line-strong)]">
            <li
              v-for="t in timeline"
              :key="t.id"
              data-item
              class="gsap-reveal grid grid-cols-1 gap-3 border-b border-hairline py-8 md:grid-cols-12 md:gap-8 md:py-10"
            >
              <div class="md:col-span-3">
                <p class="font-serif text-4xl tabular-nums text-faint md:text-5xl">
                  {{ formatDate(t.occurredAt, 'yyyy') }}
                </p>
                <p class="mt-2 font-mono text-xs text-faint">
                  {{ formatDate(t.occurredAt, 'MM-dd HH:mm:ss') }}
                </p>
              </div>
              <div class="md:col-span-9">
                <p class="font-serif text-2xl">{{ t.title }}</p>
                <p v-if="t.description" class="mt-2 leading-relaxed text-muted">
                  {{ t.description }}
                </p>
              </div>
            </li>
          </ol>
        </MotionReveal>
      </section>

      <section v-if="socials.length">
        <SharedSectionHeading
          :index="1 + (toolbox.length ? 1 : 0) + (timeline.length ? 1 : 0)"
          eyebrow="Elsewhere"
          title="找到我"
          description="下面这些地方我都会看。"
        />
        <ul class="border-t border-[var(--line-strong)]">
          <li v-for="s in socials" :key="s.id" class="border-b border-hairline">
            <a
              :href="s.url"
              target="_blank"
              rel="me noopener noreferrer"
              class="group flex items-center justify-between gap-6 py-6"
            >
              <span
                class="font-serif text-2xl transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-2 md:text-3xl"
              >
                {{ s.label }}
              </span>
              <span class="flex items-center gap-4">
                <span class="eyebrow max-sm:hidden">
                  {{ s.url.replace(/^(mailto:|https?:\/\/)/, '').replace(/\/$/, '') }}
                </span>
                <Icon
                  name="lucide:arrow-up-right"
                  class="size-5 text-faint transition-[color,transform] duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-45 group-hover:text-accent"
                />
              </span>
            </a>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
