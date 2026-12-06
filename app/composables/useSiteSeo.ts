type SeoInput = {
  title: string
  description?: string | null
  path: string
  image?: string | null
  type?: 'website' | 'article'
  publishedAt?: string | Date | null
  modifiedAt?: string | Date | null
  /** 动态生成的 OG 图路径，如 /og/posts/xxx.png。优先级低于显式 image */
  ogPath?: string | null
  /**
   * 列表页的页码。第 2 页起 canonical 带上 ?page=N、标题追加「第 N 页」——
   * 否则所有分页都声明自己是第 1 页，搜索引擎只会收录第一页，深处的旧文章没有入口。
   */
  page?: number
  /** 站内搜索结果之类的页面：允许跟链接，但不收录页面本身 */
  noindex?: boolean
}

/** 统一收口 title / description / canonical / OG / Twitter */
export function useSiteSeo(input: MaybeRefOrGetter<SeoInput>) {
  const settings = useSettings()
  const siteUrl = useSiteUrl()

  const resolved = computed(() => {
    const v = toValue(input)
    const paged = (v.page ?? 1) > 1
    const url = `${siteUrl.value}${v.path}${paged ? `?page=${v.page}` : ''}`
    const title = paged ? `${v.title} · 第 ${v.page} 页` : v.title
    const description = v.description || settings.value.siteDescription
    // 显式图 > 动态生成 > 后台配的默认图 > 站点级动态图
    const explicit = v.image || (!v.ogPath && settings.value.defaultOgImage) || null
    const image = explicit
      ? absoluteUrl(explicit, siteUrl.value)
      : `${siteUrl.value}${v.ogPath ?? '/og/default.png'}`
    // 自己生成的图尺寸是确定的，声明出来社交平台不用先下载再排版
    const generated = !explicit
    return { ...v, url, title, description, image, generated }
  })

  useSeoMeta({
    title: () => resolved.value.title,
    description: () => resolved.value.description,
    keywords: () => settings.value.siteKeywords || undefined,
    author: () => settings.value.authorName || settings.value.siteName,
    ogTitle: () => resolved.value.title,
    ogDescription: () => resolved.value.description,
    ogUrl: () => resolved.value.url,
    ogImage: () => resolved.value.image,
    ogImageWidth: () => (resolved.value.generated ? 1200 : undefined),
    ogImageHeight: () => (resolved.value.generated ? 630 : undefined),
    ogImageAlt: () => resolved.value.title,
    robots: () => (resolved.value.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'),
    ogType: () => resolved.value.type ?? 'website',
    ogSiteName: () => settings.value.siteName,
    ogLocale: 'zh_CN',
    twitterCard: 'summary_large_image',
    twitterTitle: () => resolved.value.title,
    twitterDescription: () => resolved.value.description,
    twitterImage: () => resolved.value.image,
    articlePublishedTime: () => toIso(resolved.value.publishedAt),
    articleModifiedTime: () => toIso(resolved.value.modifiedAt),
  })

  useHead({
    link: [{ rel: 'canonical', href: () => resolved.value.url }],
  })
}

/** og:image、JSON-LD 里的图必须是绝对地址，站内相对路径要补上域名 */
export function absoluteUrl(src: string, base: string): string {
  return src.startsWith('http') ? src : `${base}${src.startsWith('/') ? '' : '/'}${src}`
}

function toIso(v: string | Date | null | undefined): string | undefined {
  if (!v) return undefined
  return typeof v === 'string' ? v : v.toISOString()
}
