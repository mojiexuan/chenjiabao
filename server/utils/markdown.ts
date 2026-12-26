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

type HtmlTree = Awaited<ReturnType<typeof processor.run>>
type HtmlNode = HtmlTree['children'][number]

function headingText(node: HtmlNode): string {
  if (node.type === 'text') return node.value
  return node.type === 'element' ? node.children.map(headingText).join('') : ''
}

/** 直接取正文树中 rehype-slug 已生成的 id，包括跨标题级别的重名编号。 */
function extractToc(tree: HtmlTree): TocItem[] {
  const items: TocItem[] = []
  function visit(node: HtmlNode) {
    if (node.type !== 'element' || node.tagName === 'pre') return
    if (node.tagName === 'h2' || node.tagName === 'h3') {
      const id = node.properties.id
      const text = headingText(node).trim()
      if (id && text) items.push({ id, text, level: node.tagName === 'h2' ? 2 : 3 })
      return
    }
    node.children.forEach(visit)
  }
  tree.children.forEach(visit)
  return items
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
  const tree = await processor.run(processor.parse(post.content), post.content)
  const value = { html: processor.stringify(tree), toc: extractToc(tree) }
  renderCache.set(key, value)
  if (renderCache.size > RENDER_CACHE_LIMIT) {
    renderCache.delete(renderCache.keys().next().value!)
  }
  return value
}
