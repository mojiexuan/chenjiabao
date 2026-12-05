import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view'
import { EditorState, type Extension } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { oneDark } from '@codemirror/theme-one-dark'

/**
 * CodeMirror 编辑器。textarea 升级版，配套高亮、撤销、快捷键。
 *
 * 复用旧编辑器的大部分配置，只换成工具栏 + 快捷键的操作方式。
 */
export function useMarkdownEditor() {
  const view: Ref<EditorView | null> = ref(null)
  const el = ref<HTMLElement | null>(null)
  const { isDark } = useTheme()

  /** 主题切换时重建 —— CodeMirror 没有运行时换主题的 API。由 mount 填充 */
  let remount: (() => void) | null = null
  watch(isDark, () => remount?.())

  /**
   * 挂载编辑器。
   * @param shortcuts 工具栏同款命令的快捷键，由调用方传入 ——
   *   命令实现放在 utils/markdown-commands，这里只负责绑键。
   */
  function mount(
    target: HTMLElement,
    content = '',
    onChange?: (v: string) => void,
    shortcuts: { key: string; run: (v: EditorView) => void }[] = [],
  ) {
    // 主题切换要重建实例，把参数记下来供 remount 复用
    remount = () => {
      if (!view.value) return
      const current = view.value.state.doc.toString()
      view.value.destroy()
      view.value = null
      mount(target, current, onChange, shortcuts)
    }

    const extensions: Extension[] = [
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      history(),
      drawSelection(),
      // codeLanguages 让代码块里的语言也高亮，不只是外层 Markdown
      markdown({ base: markdownLanguage, codeLanguages: languages }),
      cmPlaceholder('用 Markdown 写点什么…图片可以直接拖进来'),
      // 自定义键位放在 defaultKeymap 之前，否则会被默认绑定吃掉
      keymap.of(
        shortcuts.map((s) => ({
          key: s.key,
          run: (v: EditorView) => {
            s.run(v)
            return true
          },
        })),
      ),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.lineWrapping, // 自动折行，代码写长了不用横向滚
      EditorView.updateListener.of((upd) => {
        if (upd.docChanged && onChange) onChange(upd.state.doc.toString())
      }),
      EditorView.theme({
        '&': { height: '100%', fontSize: '14px' },
        '.cm-content': { padding: '16px 0' },
        '.cm-line': { padding: '0 16px' },
      }),
    ]

    if (isDark.value) extensions.push(oneDark)

    const state = EditorState.create({
      doc: content,
      extensions,
    })

    view.value = new EditorView({
      state,
      parent: target,
    })

    el.value = target
  }

  function destroy() {
    view.value?.destroy()
    view.value = null
    el.value = null
    remount = null
  }

  /** 外部可直接设内容（初次加载草稿时用） */
  function setContent(text: string) {
    if (!view.value) return
    view.value.dispatch({
      changes: { from: 0, to: view.value.state.doc.length, insert: text },
    })
  }

  function getContent(): string {
    return view.value?.state.doc.toString() ?? ''
  }

  function focus() {
    view.value?.focus()
  }

  return { view, mount, destroy, setContent, getContent, focus }
}
