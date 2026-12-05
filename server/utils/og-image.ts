import { createRequire } from 'node:module'

import { Resvg, initWasm } from '@resvg/resvg-wasm'
import satori from 'satori'

/**
 * OG 图渲染：satori 排版出 SVG，resvg-wasm 光栅化成 PNG。
 *
 * 为什么不用无头浏览器：Docker 镜像要多 300MB，还得单独装中文字体。
 * 为什么字体打进仓库：satori 必须拿到字体二进制，而站点是国内部署，
 * 运行时取 Google Fonts 取不到。1.5MB 的思源黑体简中子集是可接受的代价。
 * 注意 satori 不支持 woff2，只能用 woff/ttf/otf。
 */
const FONT_FILES = {
  regular: 'fonts/NotoSansSC-Regular.woff',
  bold: 'fonts/NotoSansSC-Bold.woff',
} as const

/**
 * 品牌标。用 PNG 而不是 public/favicon.ico —— satori 不解析 ICO 容器，
 * 而且它只接受 data URI 或可下载的 URL，不认本地文件路径。
 * 这份 PNG 是从同一个 ico 里抽出来的 256×256 图层。
 */
const LOGO_FILE = 'brand/logo.png'

let fontCache: { regular: Buffer; bold: Buffer } | null = null
let logoCache: string | null | undefined
let wasmReady: Promise<void> | null = null

async function loadFonts() {
  if (fontCache) return fontCache

  const storage = useStorage('assets:server')
  const [regular, bold] = await Promise.all([
    storage.getItemRaw<Buffer>(FONT_FILES.regular),
    storage.getItemRaw<Buffer>(FONT_FILES.bold),
  ])

  if (!regular || !bold) throw new Error('OG 字体文件缺失，检查 server/assets/fonts/')

  fontCache = { regular: toBuffer(regular), bold: toBuffer(bold) }
  return fontCache
}

function toBuffer(v: Buffer | Uint8Array | ArrayBuffer): Buffer {
  if (Buffer.isBuffer(v)) return v
  return Buffer.from(v instanceof ArrayBuffer ? new Uint8Array(v) : v)
}

/** 读不到就返回 null，模板回落到站名首字，不让整张图挂掉 */
async function loadLogo(): Promise<string | null> {
  if (logoCache !== undefined) return logoCache

  try {
    const raw = await useStorage('assets:server').getItemRaw<Buffer>(LOGO_FILE)
    logoCache = raw ? `data:image/png;base64,${toBuffer(raw).toString('base64')}` : null
  } catch {
    logoCache = null
  }
  return logoCache
}

/** resvg 的 wasm 只能初始化一次，重复调用会抛错 */
function ensureWasm() {
  wasmReady ??= (async () => {
    const require = createRequire(import.meta.url)
    const wasmPath = require.resolve('@resvg/resvg-wasm/index_bg.wasm')
    const { readFile } = await import('node:fs/promises')
    await initWasm(await readFile(wasmPath))
  })()
  return wasmReady
}

export type OgImageInput = {
  title: string
  siteName: string
  /** 分类、日期之类的小字，最多两条 */
  meta?: (string | null | undefined)[]
  eyebrow?: string
}

export const OG_WIDTH = 1200
export const OG_HEIGHT = 630

// 设计令牌跟前台保持一致（app/assets/css/main.css 的 @theme）
const C = {
  page: '#FAF9F5',
  ink: '#191919',
  muted: '#6C6C6C',
  accent: '#D97757',
  manilla: '#EBDBBC',
  line: '#E5E2D9',
} as const

/** satori 吃的是类 React 元素对象，这个小助手省掉重复的 type/props 包装 */
type El = { type: string; props: Record<string, unknown> }
const box = (style: Record<string, unknown>, children: unknown): El => ({
  type: 'div',
  props: { style: { display: 'flex', ...style }, children },
})

function buildTemplate(
  v: Required<Pick<OgImageInput, 'title' | 'siteName'>> &
    OgImageInput & { logo: string | null },
): El {
  return box(
    {
      width: `${OG_WIDTH}px`,
      height: `${OG_HEIGHT}px`,
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: '72px 80px',
      background: C.page,
      fontFamily: 'Noto',
      // 左侧一道珊瑚橙竖条，和站点强调色对上
      borderLeft: `12px solid ${C.accent}`,
    },
    [
      // 顶部：站点标识。有 logo 就用图，读不到回落到站名首字方块。
      box({ alignItems: 'center', gap: '16px' }, [
        v.logo
          ? ({
              type: 'img',
              props: {
                src: v.logo,
                width: 48,
                height: 48,
                style: { objectFit: 'contain' },
              },
            } as El)
          : box(
              {
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                background: C.accent,
                color: '#fff',
                fontSize: '26px',
                fontWeight: 700,
                alignItems: 'center',
                justifyContent: 'center',
              },
              v.siteName.slice(0, 1),
            ),
        box({ fontSize: '26px', color: C.ink }, v.siteName),
        ...(v.eyebrow
          ? [
              box(
                {
                  marginLeft: '8px',
                  padding: '6px 14px',
                  borderRadius: '999px',
                  background: C.manilla,
                  color: C.ink,
                  fontSize: '20px',
                },
                v.eyebrow,
              ),
            ]
          : []),
      ]),

      // 中部：标题
      box(
        {
          flexDirection: 'column',
          fontSize: v.title.length > 28 ? '58px' : '72px',
          fontWeight: 700,
          color: C.ink,
          lineHeight: 1.28,
          // satori 不支持 line-clamp，靠固定高度 + overflow 裁掉溢出
          maxHeight: '300px',
          overflow: 'hidden',
        },
        v.title,
      ),

      // 底部：元信息 + 分隔线
      box(
        {
          flexDirection: 'column',
          gap: '20px',
        },
        [
          box({ height: '1px', background: C.line, width: '100%' }, ''),
          box(
            { alignItems: 'center', gap: '18px', fontSize: '24px', color: C.muted },
            (v.meta ?? []).flatMap((m, i) => [
              ...(i > 0 ? [box({ color: C.line }, '·')] : []),
              box({}, m),
            ]),
          ),
        ],
      ),
    ],
  )
}

/**
 * 带缓存的渲染。渲染一次约 250-400ms，社交平台抓取会重复请求同一张。
 *
 * 不用 routeRules 的 swr：Nitro 缓存层对 Buffer 走 JSON 序列化，
 * 命中缓存时返回的是 {"type":"Buffer","data":[...]} 而不是 PNG，
 * 体积还涨三倍。这里自己存 base64，取出来再还原成 Buffer。
 */
export async function renderOgImageCached(
  cacheKey: string,
  input: OgImageInput,
): Promise<Buffer> {
  const storage = useStorage('cache')
  const key = `og:${cacheKey}`

  const hit = await storage.getItem<string>(key)
  if (typeof hit === 'string' && hit) return Buffer.from(hit, 'base64')

  const png = await renderOgImage(input)
  // 存不进去也不该让请求失败，最多是每次重算
  await storage.setItem(key, png.toString('base64')).catch(() => {})
  return png
}

/** 站点名等设置改了要让旧图失效 —— 名字是画在图上的 */
export async function clearOgCache() {
  try {
    const storage = useStorage('cache')
    const keys = await storage.getKeys('og')
    await Promise.all(keys.map((k) => storage.removeItem(k)))
  } catch {
    // 清不掉就等它自然被覆盖，不影响保存流程
  }
}

export async function renderOgImage(input: OgImageInput): Promise<Buffer> {
  const [fonts, logo] = await Promise.all([loadFonts(), loadLogo()])
  // 超长标题截断，避免撑破画布
  const title = input.title.length > 60 ? `${input.title.slice(0, 60)}…` : input.title
  const meta = (input.meta ?? []).filter((s): s is string => Boolean(s && s.trim()))

  const svg = await satori(buildTemplate({ ...input, title, meta, logo }), {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    fonts: [
      { name: 'Noto', data: fonts.regular, weight: 400, style: 'normal' },
      { name: 'Noto', data: fonts.bold, weight: 700, style: 'normal' },
    ],
  })

  await ensureWasm()
  return Buffer.from(
    new Resvg(svg, { fitTo: { mode: 'width', value: OG_WIDTH } }).render().asPng(),
  )
}
