<script setup lang="ts">
defineProps<{ areaCls: string }>()

const motto = defineModel<string>('motto', { required: true })
const intro = defineModel<string>('intro', { required: true })
</script>

<template>
  <div class="mt-6 space-y-6">
    <label class="block">
      <span class="field-label">首页格言</span>
      <input
        v-model="motto"
        maxlength="100"
        placeholder="留空则不显示"
        class="field"
      />
      <span class="field-hint">显示在首页主视觉右上角，适合一句短句。</span>
    </label>

    <label class="block">
      <span class="field-label">首页引言</span>
      <textarea
        v-model="intro"
        rows="3"
        maxlength="500"
        placeholder="留空则不显示"
        :class="areaCls"
      />
      <span class="field-hint">显示在首页大标题下方，可以多行。</span>
    </label>
  </div>
</template>
