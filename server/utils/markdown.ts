import rehypeShiki from '@shikijs/rehype'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeSlug from 'rehype-slug'
import rehypeStringify from 'rehype-stringify'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'

import type { TocItem } from '#shared/types/toc'

const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), 'className'],
  },
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  // 先清掉正文里的原始 HTML，再交给受信任的 slug/高亮插件加工
  .use(rehypeSanitize, sanitizeSchema)
  .use(rehypeSlug)
  // 标题外面套一层 <a class="heading-anchor">，hover 显示锚点
  .use(rehypeAutolinkHeadings, {
    behavior: 'wrap',
    properties: { className: ['heading-anchor'] },
  })
  // 双主题高亮，靠 CSS 变量跟随 .dark 切换，不用重复渲染
  .use(rehypeShiki, {
    themes: { light: 'github-light', dark: 'github-dark-dimmed' },
    defaultColor: false,
    cssVariablePrefix: '--shiki-',
  })
  .use(rehypeStringify, { allowDangerousHtml: true })

export async function renderMarkdown(markdown: string): Promise<string> {
  const file = await processor.process(markdown)
  return String(file)
}

/**
 * 文章详情的渲染缓存。
 *
 * 页面级 SWR 只罩住整页 HTML；站内跳转走的是 /api/posts/[slug]，
 * 每次都要把整篇正文过一遍 shiki，长文要几十毫秒。按「id + 更新时间」缓存，
 * 改过文章 updatedAt 就变，旧条目自然失效，不需要主动清。
 * 只留最近 64 篇，Map 的插入顺序就是淘汰顺序。
 */
const RENDER_CACHE_LIMIT = 64
const renderCache = new Map<string, { html: string; toc: TocItem[] }>()

export async function renderPost(post: { id: number; updatedAt: Date; content: string }) {
  const key = `${post.id}:${post.updatedAt.getTime()}`
  const hit = renderCache.get(key)
  if (hit) {
    // 命中后挪到队尾，最近读过的不先被淘汰
    renderCache.delete(key)
    renderCache.set(key, hit)
    return hit
  }
  const value = { html: await renderMarkdown(post.content), toc: extractToc(post.content) }
  renderCache.set(key, value)
  if (renderCache.size > RENDER_CACHE_LIMIT) {
    renderCache.delete(renderCache.keys().next().value!)
  }
  return value
}

/** 从 Markdown 原文抽 h2/h3 生成目录，跳过代码块内的 # */
export function extractToc(markdown: string): TocItem[] {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, '')
  const items: TocItem[] = []
  const re = /^(#{2,3})\s+(.+)$/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(withoutCode))) {
    const level = m[1]!.length
    const text = m[2]!.replace(/[*_`]/g, '').trim()
    items.push({ id: slugifyHeading(text), text, level })
  }
  return items
}

/** 与 rehype-slug (github-slugger) 保持一致的 id 生成规则 */
function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w一-龥\s-]/g, '')
    .replace(/\s+/g, '-')
}
