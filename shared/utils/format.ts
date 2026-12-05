/** 眉标/列表里的紧凑日期：2026.07.18。等宽字体下数字对齐，不混中文 */
export const DATE_DOT = 'yyyy.MM.dd'

/** 两位补零：编号、页码、计数、时分。全站统一用它，别再手写 padStart */
export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * 日期格式化，只认 yyyy / MM / M / dd / d / HH / mm / ss 八个记号，其余字符原样输出。
 *
 * 不用 date-fns：全站只用到这几个记号，为它多下载几十 KB 不划算。
 * 和 date-fns 一样按运行环境的本地时区取值。
 */
export function formatDate(
  date: Date | string | null | undefined,
  pattern = 'yyyy 年 M 月 d 日',
): string {
  if (!date) return ''
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  const parts: Record<string, string> = {
    yyyy: String(d.getFullYear()),
    MM: pad2(d.getMonth() + 1),
    M: String(d.getMonth() + 1),
    dd: pad2(d.getDate()),
    d: String(d.getDate()),
    HH: pad2(d.getHours()),
    mm: pad2(d.getMinutes()),
    ss: pad2(d.getSeconds()),
  }
  return pattern.replace(/yyyy|MM|M|dd|d|HH|mm|ss/g, (token) => parts[token]!)
}

/** 中文按字数、英文按词数估算阅读时长 */
export function readingTime(content: string): number {
  const chinese = (content.match(/[一-龥]/g) || []).length
  const words = content.replace(/[一-龥]/g, '').split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.ceil(chinese / 400 + words / 200))
}

/**
 * 从 Markdown 正文自动截摘要。
 *
 * 只取第一段正文，不把标题也拼进来 —— 直接剥符号的话，
 * 「## 第一节」会和后面的段落连成「第一节 设计原则 克制是关键」，读起来像乱码。
 */
export function excerptFrom(markdown: string, length = 150): string {
  const body = markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/^\s*(#{1,6}|>)\s.*$/gm, '') // 整行丢掉标题和引用
    .replace(/^\s*[-*+]\s+/gm, '') // 列表符号
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/[*_`~]/g, '')

  // 空行分段，取第一个非空段落
  const first = body
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .find((p) => p.length > 0)

  const plain = first ?? ''
  return plain.length > length ? `${plain.slice(0, length)}…` : plain
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds) return ''
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${pad2(s)}`
}
