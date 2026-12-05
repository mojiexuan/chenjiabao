import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-01-01',
  future: { compatibilityVersion: 4 },

  modules: ['@nuxt/icon', '@nuxt/image', '@vueuse/nuxt', '@nuxt/eslint'],

  icon: {
    // 图标在构建时打进产物，运行时不请求外部 API
    provider: 'iconify',
    serverBundle: { collections: ['lucide'] },
    /*
     * clientBundle 是必需的，不是优化项。
     *
     * serverBundle 只覆盖 SSR 渲染出来的图标。两类图标会漏到浏览器侧：
     *   1. /admin/** 是 ssr:false，整个后台的图标都不经过服务端渲染
     *   2. v-if="mounted" 之类客户端才挂载的图标（如 ThemeToggle 的 moon/sun）
     * 这些会在运行时请求 api.iconify.design —— 断网/内网部署时图标全空，
     * 而且把用到哪些图标（等于页面结构）泄露给第三方。
     *
     * scan 让构建时扫源码里的图标名一起打包。实测修复前后台有 20 个图标走外网。
     */
    clientBundle: {
      scan: {
        /*
         * 默认只扫 .vue/.jsx/.tsx/.md，纯 .ts 不扫（官方为性能考虑）。
         * 但后台导航树把图标名写在 shared/utils/admin-nav.ts 里，
         * 不补这条的话 folder-tree / folder-open / settings / tags 这几个
         * 只在该文件出现过的图标会漏到外网 —— 实测过。
         */
        globInclude: ['**/*.{vue,jsx,tsx,md}', 'shared/utils/*.ts', 'app/**/*.ts'],
      },
      // 扫不到的动态图标名在这里补，避免又漏到外网
      icons: ['lucide:sun', 'lucide:moon'],
      // 超过这个体积构建时会警告，提醒别把整个集合打进首屏
      sizeLimitKb: 256,
    },
    /*
     * 浏览器侧禁止兜底到 api.iconify.design。
     *
     * 光靠 clientBundle 不够：图标数据虽然打进了 chunk，但 chunk 加载完成前
     * Icon 组件已经发出兜底请求，实测仍有 6 个图标漏到外网。
     * 改成 server-only 之后，客户端缺图标时改问我们自己的
     * /api/_nuxt_icon/（serverBundle 已把 lucide 全集打进服务端），
     * 断网和内网部署都能正常显示，也不再泄露用到哪些图标。
     */
    fallbackToApi: 'server-only',
  },

  css: ['~/assets/css/main.css'],

  vite: {
    plugins: [tailwindcss()],
  },

  // 图片全部走对象存储 + CDN，不做本地 IPX 转换（免装 sharp）
  image: {
    // 只给自己上传到 OSS 的图拼缩放参数，其余原样输出，见 app/providers/oss.ts
    provider: 'oss',
    providers: {
      oss: { provider: '~/providers/oss.ts' },
    },
    // 只出 1x / 2x 两档，三倍屏也用 2x：肉眼几乎分不出，流量差一倍多
    densities: [1, 2],
  },

  app: {
    head: {
      htmlAttrs: { lang: 'zh-CN' },
      // 在 HTML 解析阶段就打上 dark class，避免暗色模式闪白屏
      script: [
        {
          innerHTML: `(function(){try{var s=localStorage.getItem('theme');var d=s==='dark'||(!s&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark')}catch(e){}})();`,
        },
      ],
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: 'any' },
        // 256×256 的 ico 也能当 iOS 主屏图标用，省一个文件
        { rel: 'apple-touch-icon', href: '/favicon.ico' },
        /*
         * 字体走 Google Fonts 的 .cn 镜像，国内外都能访问。
         * 中文字体（思源宋体、马善政毛笔）按 unicode-range 切成上百个小切片，
         * 浏览器只下载页面上真正出现的字所在的切片，不是整包几 MB。
         * 之前只在 font-family 里写了 'Noto Serif SC' 却从没加载过它，
         * 中文标题在 Windows 上全部回落成系统宋体 —— 这是「看着丑」的头号原因。
         */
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
    // ali-oss 的 lib 里 .js 和 .ts 并排放，Rollup 会优先解析到 .ts 而报错。
    // 直接标成 Rollup external，运行时从 node_modules require。
    // resvg-wasm 要按原样保留包结构，运行时才能 resolve 到 index_bg.wasm
    rollupConfig: {
      external: ['ali-oss', '@resvg/resvg-wasm'],
    },
    externals: {
      external: ['ali-oss', '@resvg/resvg-wasm'],
    },
  },

  // 服务端的环境变量统一从 server/utils/env.ts 读取并在启动时校验，
  // 不进 runtimeConfig —— 这样 Docker 可以在运行时注入而不必参与构建。
  runtimeConfig: {
    public: {
      // 站点名称/描述等已改为后台设置项（site_settings 表）。
      // siteUrl 留在这里作为后台未填写时的回退，用 NUXT_PUBLIC_SITE_URL 覆盖。
      siteUrl: 'http://localhost:3000',
      // Bucket 没开图片处理、或者换了不支持 x-oss-process 的存储时，
      // 用 NUXT_PUBLIC_OSS_IMAGE_ENABLED=false 关掉，图片退回原图直出
      ossImage: { enabled: true },
    },
  },

  routeRules: {
    '/': { swr: 300 },
    '/posts': { swr: 300 },
    '/posts/**': { swr: 300 },
    '/categories/**': { swr: 300 },
    '/tags/**': { swr: 300 },
    '/videos': { swr: 600 },
    '/gallery/**': { swr: 600 },
    '/links': { swr: 3600 },
    // 后台改项目会主动清缓存，这里的时长只是兜底
    '/projects': { swr: 3600 },
    '/about': { swr: 3600 },
    // OG 图不能用 swr：Nitro 的缓存层会把 Buffer 走 JSON 序列化，
    // 命中缓存时返回的是 {"type":"Buffer",...} 而不是 PNG。
    // 改由 server/utils/og-image.ts 自己按 base64 缓存。
    // 后台纯客户端渲染，且不进搜索引擎索引（robots.txt 已 Disallow）
    '/admin/**': { ssr: false },
  },
})
