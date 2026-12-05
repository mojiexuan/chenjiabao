/**
 * 命令面板的开关状态。抽成 composable 是为了让页头的按钮
 * 和全局快捷键操作同一份状态。
 */
export function useCommandPalette() {
  const open = useState('command-palette', () => false)

  return {
    open,
    toggle: () => (open.value = !open.value),
    show: () => (open.value = true),
    hide: () => (open.value = false),
  }
}
