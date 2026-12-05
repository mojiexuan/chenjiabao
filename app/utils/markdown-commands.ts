import type { EditorView } from '@codemirror/view'

/**
 * Markdown 编辑命令。只依赖 EditorView，不碰组件状态 ——
 * 工具栏按钮、快捷键、拖拽上传都调这里，行为保证一致。
 */

/** 用成对标记包裹选区；已包裹则取消（像 Word 的加粗按钮那样可切换） */
export function toggleWrap(view: EditorView, marker: string, endMarker = marker) {
  const { from, to } = view.state.selection.main
  const selected = view.state.sliceDoc(from, to)

  // 选区外侧是否已有标记
  const before = view.state.sliceDoc(Math.max(0, from - marker.length), from)
  const after = view.state.sliceDoc(to, Math.min(view.state.doc.length, to + endMarker.length))

  if (before === marker && after === endMarker) {
    view.dispatch({
      changes: [
        { from: from - marker.length, to: from, insert: '' },
        { from: to, to: to + endMarker.length, insert: '' },
      ],
      selection: { anchor: from - marker.length, head: to - marker.length },
    })
    view.focus()
    return
  }

  // 选区内侧已有标记（用户连选了标记本身）
  if (selected.startsWith(marker) && selected.endsWith(endMarker) && selected.length > marker.length + endMarker.length) {
    const inner = selected.slice(marker.length, selected.length - endMarker.length)
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: { anchor: from, head: from + inner.length },
    })
    view.focus()
    return
  }

  view.dispatch({
    changes: { from, to, insert: `${marker}${selected}${endMarker}` },
    // 没选中内容时把光标放到标记中间，可以直接接着打字
    selection: selected
      ? { anchor: from + marker.length, head: to + marker.length }
      : { anchor: from + marker.length },
  })
  view.focus()
}

/** 给选中的每一行加/去前缀（标题、引用、列表） */
export function toggleLinePrefix(view: EditorView, prefix: string) {
  const { from, to } = view.state.selection.main
  const startLine = view.state.doc.lineAt(from)
  const endLine = view.state.doc.lineAt(to)

  const changes: { from: number; to: number; insert: string }[] = []
  // 全部行都已有前缀才算「已开启」，此时点击是取消
  let allPrefixed = true

  for (let n = startLine.number; n <= endLine.number; n++) {
    const line = view.state.doc.line(n)
    if (!line.text.startsWith(prefix)) {
      allPrefixed = false
      break
    }
  }

  for (let n = startLine.number; n <= endLine.number; n++) {
    const line = view.state.doc.line(n)
    if (allPrefixed) {
      changes.push({ from: line.from, to: line.from + prefix.length, insert: '' })
    } else if (!line.text.startsWith(prefix)) {
      // 换标题级别时先清掉原有的 # 前缀，避免叠成 ### ##
      const existing = /^(#{1,6}\s|>\s|-\s|\d+\.\s|- \[[ x]\]\s)/.exec(line.text)
      const replaceTo = prefix.startsWith('#') && existing?.[0]?.startsWith('#')
        ? line.from + existing[0].length
        : line.from
      changes.push({ from: line.from, to: replaceTo, insert: prefix })
    }
  }

  if (changes.length) view.dispatch({ changes })
  view.focus()
}

/** 在光标处插入文本，可指定插入后光标的相对偏移 */
export function insertText(view: EditorView, text: string, cursorOffset?: number) {
  const { from, to } = view.state.selection.main
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + (cursorOffset ?? text.length) },
  })
  view.focus()
}

/** 插入链接：有选区就把选区当链接文字 */
export function insertLink(view: EditorView, url = '') {
  const { from, to } = view.state.selection.main
  const selected = view.state.sliceDoc(from, to)
  const text = selected || '链接文字'
  const snippet = `[${text}](${url})`

  view.dispatch({
    changes: { from, to, insert: snippet },
    // 光标落在括号里等着填地址；已有地址则选中链接文字
    selection: url
      ? { anchor: from + 1, head: from + 1 + text.length }
      : { anchor: from + text.length + 3 },
  })
  view.focus()
}

/** 插入图片。上传完成后调用，url 已确定 */
export function insertImage(view: EditorView, url: string, alt = '') {
  const { from } = view.state.selection.main
  const line = view.state.doc.lineAt(from)
  // 图片自成一段，前面不是空行就先补个换行
  const prefix = line.text.trim() && line.from !== from ? '\n\n' : line.text.trim() ? '\n' : ''
  insertText(view, `${prefix}![${alt}](${url})\n`)
}

/** 插入代码块 */
export function insertCodeBlock(view: EditorView, lang = '') {
  const { from, to } = view.state.selection.main
  const selected = view.state.sliceDoc(from, to)
  const body = selected || '// 代码'
  const snippet = `\`\`\`${lang}\n${body}\n\`\`\`\n`
  view.dispatch({
    changes: { from, to, insert: snippet },
    // 光标落在语言标识处，方便立刻指定语言
    selection: { anchor: from + 3 + lang.length },
  })
  view.focus()
}

/** 插入表格骨架 */
export function insertTable(view: EditorView, cols = 3, rows = 2) {
  const header = `| ${Array.from({ length: cols }, (_, i) => `列 ${i + 1}`).join(' | ')} |`
  const divider = `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`
  const body = Array.from(
    { length: rows },
    () => `| ${Array.from({ length: cols }, () => '  ').join(' | ')} |`,
  ).join('\n')

  insertText(view, `\n${header}\n${divider}\n${body}\n`)
}

/** 分割线 */
export function insertDivider(view: EditorView) {
  insertText(view, '\n---\n')
}

/** 统计：中文按字算，英文按词算，跟阅读时间的口径保持一致 */
export function countWords(text: string): number {
  const cjk = (text.match(/[一-龥]/g) ?? []).length
  const words = (text.replace(/[一-龥]/g, ' ').match(/\b\w+\b/g) ?? []).length
  return cjk + words
}
