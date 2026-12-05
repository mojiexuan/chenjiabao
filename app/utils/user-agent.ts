/**
 * 把 User-Agent 解析成「Chrome · Windows」这样的可读标签。
 *
 * 只做粗粒度识别，够登录设备列表用。不追求准确到版本号 ——
 * UA 本来就可以伪造，精确解析没有意义，也不值得引一个库。
 */

const BROWSERS: [RegExp, string][] = [
  // Edge / Opera 的 UA 里也含 Chrome，必须排在前面
  [/Edg\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
  [/curl\//, 'curl'],
]

const SYSTEMS: [RegExp, string][] = [
  [/Windows NT 10|Windows NT 11/, 'Windows'],
  [/Windows/, 'Windows'],
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/Linux/, 'Linux'],
]

function match(ua: string, table: [RegExp, string][]): string | null {
  for (const [re, label] of table) {
    if (re.test(ua)) return label
  }
  return null
}

export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return '未知设备'

  const browser = match(ua, BROWSERS)
  const system = match(ua, SYSTEMS)

  if (browser && system) return `${browser} · ${system}`
  return browser ?? system ?? '未知设备'
}

/** 移动端和桌面端给不同图标，列表里一眼能分出来 */
export function deviceIcon(ua: string | null | undefined): string {
  if (!ua) return 'lucide:help-circle'
  if (/iPhone|iPod|Android.*Mobile/.test(ua)) return 'lucide:smartphone'
  if (/iPad|Tablet|Android/.test(ua)) return 'lucide:tablet'
  return 'lucide:monitor'
}
