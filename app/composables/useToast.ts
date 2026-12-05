export type Toast = {
  id: number
  message: string
  type: 'success' | 'error' | 'info'
}

let seq = 0

/** 轻量 toast，够用就行，不引第三方 */
export function useToast() {
  const toasts = useState<Toast[]>('toasts', () => [])

  function push(message: string, type: Toast['type'] = 'info', duration = 3200) {
    const id = ++seq
    toasts.value = [...toasts.value, { id, message, type }]
    if (import.meta.client) {
      setTimeout(() => dismiss(id), duration)
    }
  }

  function dismiss(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  return {
    toasts,
    dismiss,
    success: (m: string) => push(m, 'success'),
    error: (m: string) => push(m, 'error', 4500),
    info: (m: string) => push(m, 'info'),
  }
}
