import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-01-01',
  future: { compatibilityVersion: 4 },

  modules: ['@nuxt/icon', '@nuxt/image', '@vueuse/nuxt', '@nuxt/eslint'],

  icon: {
    provider: 'iconify',
    serverBundle: { collections: ['lucide'] },
    // 后台是 SPA，客户端挂载的图标也一起打包，避免运行时回源
    clientBundle: {
      scan: {
        globInclude: ['**/*.{vue,jsx,tsx,md}', 'shared/utils/*.ts', 'app/**/*.ts'],
      },
      icons: ['lucide:sun', 'lucide:moon'],
      sizeLimitKb: 256,
    },
    // 缺图标时只查本地 server bundle，不请求 api.iconify.design
    fallbackToApi: 'server-only',
  },

  css: ['~/assets/css/main.css'],

  vite: {
    plugins: [tailwindcss()],
  },

  // 图片走 OSS + CDN，不做本地 IPX 转换
  image: {
    provider: 'oss',
    providers: {
      oss: { provider: '~/providers/oss.ts' },
    },
    densities: [1, 2],
  },

  app: {
    head: {
      htmlAttrs: { lang: 'zh-CN' },
      // 在 HTML 解析阶段就打上 dark class，避免暗色模式闪白屏
      script: [
        {
          innerHTML: `document.documentElement.classList.add('js');(function(){try{var s=localStorage.getItem('theme');var d=s==='dark'||(!s&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark')}catch(e){}})();`,
        },
      ],
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: 'any' },
        { rel: 'apple-touch-icon', href: '/favicon.ico' },
        // 字体走 Google Fonts 的 .cn 镜像，中文按 unicode-range 切片
        { rel: 'preconnect', href: 'https://fonts.googleapis.cn' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.cn', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.cn/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..600;1,6..72,300..500&family=Inter+Tight:wght@300..600&family=JetBrains+Mono:wght@400;500&family=Noto+Serif+SC:wght@400;500;600&family=Ma+Shan+Zheng&display=swap',
        },
        { rel: 'alternate', type: 'application/rss+xml', href: '/rss.xml' },
      ],
    },
  },

  nitro: {
    compressPublicAssets: true,
    // ali-oss 与 resvg-wasm 需保持运行时解析
    rollupConfig: {
      external: ['ali-oss', '@resvg/resvg-wasm'],
    },
    externals: {
      external: ['ali-oss', '@resvg/resvg-wasm'],
    },
  },

  // 服务端环境变量统一从 server/utils/env.ts 读取，不进 runtimeConfig
  runtimeConfig: {
    public: {
      // 后台未填站点地址时的回退值，可用 NUXT_PUBLIC_SITE_URL 覆盖
      siteUrl: 'http://localhost:3000',
      ossImage: { enabled: true },
    },
  },

  routeRules: {
    // 后台纯客户端渲染，robots.txt 已禁止抓取
    '/admin/**': { ssr: false },
  },
})
