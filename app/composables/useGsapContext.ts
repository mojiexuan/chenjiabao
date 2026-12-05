import type { Ref } from 'vue'

/**
 * 在 gsap.context 里跑动画，组件卸载时自动 revert。
 * 关了动效偏好就直接把元素显示出来，不播动画。
 */
export function useGsapContext(
  scope: Ref<HTMLElement | null>,
  setup: (ctx: { self: HTMLElement }) => void,
) {
  let ctx: ReturnType<typeof gsap.context> | null = null

  onMounted(() => {
    const el = scope.value
    if (!el) return

    ensureGsap()

    if (prefersReducedMotion()) {
      gsap.set(el.querySelectorAll('.gsap-reveal, .gsap-split'), {
        opacity: 1,
        visibility: 'visible',
        clearProps: 'transform',
      })
      return
    }

    ctx = gsap.context(() => setup({ self: el }), el)
  })

  onBeforeUnmount(() => {
    ctx?.revert()
    ctx = null
  })
}
