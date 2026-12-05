<script setup lang="ts">
/**
 * 品牌标。显示 public/favicon.ico（256×256，够清晰），
 * 加载失败则回落到站点名首字。
 *
 * 回落是有意留的：图标文件被删或改名时不该出现破图，
 * 而且首字方块本身就是站点原来的视觉标识。
 */
withDefaults(
  defineProps<{
    /** Tailwind 尺寸类，如 size-7 / size-8 */
    size?: string
    /** 圆角，默认媒体圆角；头像位传 rounded-full */
    rounded?: string
    /** 首字回落时的字号 */
    textClass?: string
  }>(),
  {
    size: 'size-7',
    rounded: 'rounded-[var(--radius-media)]',
    textClass: 'text-[13px]',
  },
)

const settings = useSettings()
const failed = ref(false)
</script>

<template>
  <!--
    图标是透明背景、M 为白色实心，明暗主题下都看得清，所以不垫底色。
    只有回落到首字时才需要珊瑚橙方块。
  -->
  <span
    :class="[
      'relative block shrink-0 font-medium',
      failed && 'bg-accent text-on-accent',
      size,
      rounded,
    ]"
  >
    <!--
      cover 而非 contain：图标四周自带留白，contain 会让它在 28px 容器里
      缩到只占中间一小块，几乎看不见；cover 填满后视觉重量才够。
    -->
    <img
      v-if="!failed"
      src="/favicon.ico"
      alt=""
      class="absolute inset-0 size-full object-cover"
      @error="failed = true"
    />
    <span v-else :class="['grid size-full place-items-center', textClass]">
      {{ settings.siteName.slice(0, 1) }}
    </span>
  </span>
</template>
