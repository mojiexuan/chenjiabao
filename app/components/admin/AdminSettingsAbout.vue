<script setup lang="ts">
defineProps<{ areaCls: string }>()

const authorBio = defineModel<string>('authorBio', { required: true })
const aboutIntro = defineModel<string>('aboutIntro', { required: true })
const aboutPreface = defineModel<string>('aboutPreface', { required: true })
</script>

<template>
  <div class="mt-6 space-y-6">
    <label class="block">
      <span class="field-label">作者简介</span>
      <textarea
        v-model="authorBio"
        rows="3"
        maxlength="500"
        placeholder="留空则用站点描述。显示在关于页顶部。"
        :class="areaCls"
      />
    </label>

    <label class="block">
      <span class="field-label">关于页导语</span>
      <textarea
        v-model="aboutIntro"
        rows="2"
        maxlength="500"
        placeholder="留空则沿用作者简介"
        :class="areaCls"
      />
      <span class="field-hint">显示在关于页标题下方；和作者简介分开配，导语可以更短。</span>
    </label>

    <label class="block">
      <span class="field-label">关于页自述正文</span>
      <textarea
        v-model="aboutPreface"
        rows="8"
        maxlength="4000"
        placeholder="关于页「自述」区的正文"
        :class="areaCls"
      />
      <span class="field-hint">用空行分段；留空则自述区不显示正文。</span>
    </label>
  </div>
</template>
