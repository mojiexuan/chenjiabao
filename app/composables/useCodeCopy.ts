/**
 * 给渲染出的代码块加复制按钮。
 *
 * 服务端 Shiki 输出的是纯静态 HTML，没法在渲染阶段挂 Vue 组件，
 * 所以挂载后用原生 DOM 补上 —— 比把整个 prose 换成组件渲染轻得多。
 */
export function useCodeCopy(container: Ref<HTMLElement | null>) {
  const cleanups: (() => void)[] = []

  function decorate() {
    const root = container.value
    if (!root) return

    root.querySelectorAll<HTMLPreElement>('pre').forEach((pre) => {
      // 重复调用时不要挂第二个按钮（内容刷新会重跑）
      if (pre.dataset.copyReady === '1') return
      pre.dataset.copyReady = '1'

      const btn = document.createElement('button')
      btn.type = 'button'
      // 用真实 class 而不是 Tailwind 原子类：这段 HTML 是运行时拼的，
      // Tailwind 扫不到源码里的类名，编译产物里不会有对应样式。
      btn.className = 'code-copy'
      btn.setAttribute('aria-label', '复制代码')
      btn.innerHTML = ICON_COPY

      const onClick = async () => {
        const code = pre.querySelector('code')?.textContent ?? ''
        try {
          await navigator.clipboard.writeText(code)
          btn.innerHTML = ICON_DONE
          btn.setAttribute('aria-label', '已复制')
          setTimeout(() => {
            btn.innerHTML = ICON_COPY
            btn.setAttribute('aria-label', '复制代码')
          }, 1800)
        } catch {
          btn.setAttribute('aria-label', '复制失败')
        }
      }

      btn.addEventListener('click', onClick)
      pre.appendChild(btn)

      cleanups.push(() => {
        btn.removeEventListener('click', onClick)
        btn.remove()
        delete pre.dataset.copyReady
      })
    })
  }

  onMounted(decorate)

  onBeforeUnmount(() => {
    cleanups.forEach((fn) => fn())
    cleanups.length = 0
  })

  return { decorate }
}

const ICON_COPY =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>'

const ICON_DONE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
