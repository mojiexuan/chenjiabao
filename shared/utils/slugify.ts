import { pinyin } from 'pinyin-pro'

/**
 * 中文标题转可读 slug：「我的第一篇文章」→「wo-de-di-yi-pian-wen-zhang」
 *
 * 单独成文件，不和 formatDate 放一起：pinyin-pro 带着一份几百 KB 的字典，
 * 放在 format.ts 里时，前台每个用到日期格式化的页面都会把字典一起下载下来。
 * 现在只有后台的文章表单和服务端会引到它。
 */
export function slugify(input: string): string {
  const hasChinese = /[一-龥]/.test(input)
  const base = hasChinese
    ? pinyin(input, { toneType: 'none', type: 'array' }).join('-')
    : input
  return (
    base
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 100) || 'untitled'
  )
}
