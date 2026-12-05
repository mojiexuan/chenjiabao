<script setup lang="ts">
type Item = { id: number; label: string; url: string; icon: string }

const props = withDefaults(defineProps<{ items: Item[]; size?: 'sm' | 'md' }>(), { size: 'md' })

/** sm 用在作者卡这类紧凑区域，md 是页脚/关于页的默认尺寸 */
const boxCls = computed(() => (props.size === 'sm' ? 'size-9' : 'size-11'))
const iconCls = computed(() => (props.size === 'sm' ? 'size-4' : 'size-[18px]'))

const ICON_MAP: Record<string, string> = {
  github: 'lucide:github',
  twitter: 'lucide:twitter',
  x: 'lucide:twitter',
  youtube: 'lucide:youtube',
  bilibili: 'lucide:tv',
  instagram: 'lucide:instagram',
  mail: 'lucide:mail',
  email: 'lucide:mail',
  wechat: 'lucide:message-circle',
  weibo: 'lucide:globe',
  telegram: 'lucide:send',
  rss: 'lucide:rss',
  zhihu: 'lucide:globe',
  juejin: 'lucide:globe',
  linkedin: 'lucide:linkedin',
}

function iconFor(key: string) {
  return ICON_MAP[key.toLowerCase()] ?? 'lucide:link-2'
}
</script>

<template>
  <ul class="flex flex-wrap items-center gap-2">
    <li v-for="s in items" :key="s.id">
      <a
        :href="s.url"
        target="_blank"
        rel="me noopener noreferrer"
        :aria-label="s.label"
        :title="s.label"
        :class="[
          // 圆形描边 → 悬停墨色实心：和分享按钮、分页、区块箭头同一套反馈
          'group grid place-items-center rounded-full border border-[var(--line-strong)] text-muted transition-colors duration-300 hover:border-[var(--fg)] hover:bg-[var(--fg)] hover:text-[var(--bg)]',
          boxCls,
        ]"
      >
        <Icon
          :name="iconFor(s.icon)"
          :class="iconCls"
        />
      </a>
    </li>
  </ul>
</template>
