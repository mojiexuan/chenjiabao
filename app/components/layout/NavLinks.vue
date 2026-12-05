<script setup lang="ts">
import { NAV_ITEMS } from '#shared/constants/site'

defineProps<{ mobile?: boolean }>()
const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()

function isActive(to: string) {
  return route.path === to || route.path.startsWith(`${to}/`)
}
</script>

<template>
  <!-- 移动端：大字号编号列表，像一本书的目录页 -->
  <ul v-if="mobile" class="flex flex-col border-t border-hairline">
    <li v-for="(item, i) in NAV_ITEMS" :key="item.to" class="border-b border-hairline">
      <NuxtLink
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        :class="[
          'flex items-baseline gap-5 py-5 transition-colors',
          isActive(item.to) ? 'text-accent' : 'text-body',
        ]"
        @click="emit('navigate')"
      >
        <span class="eyebrow w-6 shrink-0" aria-hidden="true">
          {{ pad2(i + 1) }}
        </span>
        <span class="font-serif text-[2rem] leading-none tracking-[0.08em]">{{ item.label }}</span>
      </NuxtLink>
    </li>
  </ul>

  <!-- 桌面端：一行文字，当前页下方一粒朱砂点 —— 比下划线轻，像句读 -->
  <ul v-else class="flex items-center gap-1">
    <li v-for="item in NAV_ITEMS" :key="item.to">
      <NuxtLink
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        :class="[
          'relative block px-3.5 py-2 text-[15px] tracking-[0.12em] transition-colors duration-300',
          isActive(item.to) ? 'text-body' : 'text-muted hover:text-body',
        ]"
      >
        {{ item.label }}
        <span
          aria-hidden="true"
          :class="[
            'absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-accent transition-[opacity,scale] duration-500 ease-[var(--ease-out-expo)]',
            isActive(item.to) ? 'scale-100 opacity-100' : 'scale-0 opacity-0',
          ]"
        />
      </NuxtLink>
    </li>
  </ul>
</template>
