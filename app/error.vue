<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()

const is404 = computed(() => props.error.statusCode === 404)

useHead({ title: is404.value ? '页面不存在' : '出错了' })
useSeoMeta({ robots: 'noindex, nofollow' })

function goHome() {
  clearError({ redirect: '/' })
}
</script>

<template>
  <div class="min-h-dvh bg-page text-body">
    <LayoutSiteHeader />
    <!--
      错误页也用圆相：一个没画完的圈里写状态码 ——
      「此路不通」的意思，用首页同一个视觉签名表达，而不是一张通用插画。
    -->
    <main class="container-page grid min-h-[calc(100dvh-var(--header-h))] items-center py-16">
      <div class="grid grid-cols-1 items-center gap-12 md:grid-cols-12">
        <div class="relative mx-auto w-[min(80vw,26rem)] md:col-span-5 md:mx-0 md:w-full" aria-hidden="true">
          <HomeEnsoMark class="size-full opacity-90" />
          <span
            class="absolute inset-0 grid place-items-center font-serif text-[clamp(4rem,10vw,7rem)] leading-none tabular-nums"
          >
            {{ is404 ? '404' : error.statusCode || '500' }}
          </span>
        </div>

        <div class="md:col-span-6 md:col-start-7">
          <p class="eyebrow">{{ is404 ? 'Not Found' : 'Error' }}</p>
          <h1 class="mt-5 text-display-sm">
            {{ is404 ? '这一页，没有写下来' : '页面加载失败' }}
          </h1>
          <p class="mt-6 max-w-md text-lg leading-relaxed text-muted">
            {{
              is404
                ? '可能是链接写错了，也可能是内容已经被我删掉了。'
                : '可能是网络问题，也可能是我代码没写好。刷新试试？'
            }}
          </p>

          <div class="mt-10 flex flex-wrap gap-3">
            <UiAppButton size="lg" class="group" @click="goHome">
              回到首页
              <Icon
                name="lucide:arrow-right"
                class="size-4 transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-1"
              />
            </UiAppButton>
            <UiAppButton to="/posts" size="lg" variant="secondary">看看文章</UiAppButton>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>
