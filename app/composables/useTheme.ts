/**
 * 暗色模式：状态存 localStorage，SSR 阶段不猜，
 * 首屏由 plugins/theme.client.ts 在 body 前同步应用，避免闪白。
 */
export function useTheme() {
  const isDark = useState('theme:dark', () => false)

  function apply(dark: boolean) {
    isDark.value = dark
    if (import.meta.client) {
      document.documentElement.classList.toggle('dark', dark)
      localStorage.setItem('theme', dark ? 'dark' : 'light')
    }
  }

  function toggle() {
    apply(!isDark.value)
  }

  onMounted(() => {
    isDark.value = document.documentElement.classList.contains('dark')
  })

  return { isDark, toggle, apply }
}
