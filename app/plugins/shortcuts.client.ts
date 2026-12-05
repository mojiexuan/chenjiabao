/**
 * 全局快捷键：⌘K / Ctrl+K 开命令面板。
 *
 * 只在客户端注册。面板自己处理 Esc 和方向键，这里只管唤起。
 */
export default defineNuxtPlugin(() => {
  const { toggle } = useCommandPalette()

  function isTyping(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null
    if (!el) return false
    const tag = el.tagName
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      el.isContentEditable ||
      // CodeMirror 的编辑区
      Boolean(el.closest?.('.cm-editor'))
    )
  }

  useEventListener(document, 'keydown', (e: KeyboardEvent) => {
    // ⌘K 在输入框里也该生效（面板自己的输入框除外，那里 Esc 就够了），
    // 但单独的 / 之类的键位不能抢正在打字的用户
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      toggle()
      return
    }

    // 斜杠快捷键：仅在没聚焦输入框时
    if (e.key === '/' && !isTyping(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      toggle()
    }
  })
})
