/**
 * 校验模板里的组件引用能不能解析到。
 *
 * 为什么需要这个：Nuxt 的组件自动导入**写错名字不报错** ——
 * 未解析的组件会渲染成同名的自定义元素，页面上就是一块空白，
 * 控制台在生产构建下也不一定有警告。这个项目里已经栽过三次：
 *   1. <AdminAdminSidebar />  实际注册名是 AdminSidebar（目录前缀会去重）
 *   2. <AdminAdminPageTitle /> 同上，14 个文件全错
 *   3. <ToastHost />          实际是 UiToastHost，导致全站 toast 从未显示过
 *
 * 用法：node scripts/check-components.mjs
 * 前置：先跑过 nuxt prepare（需要 .nuxt/components.d.ts）
 */
import { readFileSync, existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'

const DTS = '.nuxt/components.d.ts'

if (!existsSync(DTS)) {
  console.error(`✖ 找不到 ${DTS}，先跑 npx nuxt prepare`)
  process.exit(1)
}

/** Nuxt / Vue 内置组件，不在 components.d.ts 里 */
const BUILTIN = new Set([
  'NuxtPage', 'NuxtLayout', 'NuxtLink', 'NuxtImg', 'NuxtPicture',
  'NuxtRouteAnnouncer', 'NuxtLoadingIndicator', 'NuxtErrorBoundary',
  'NuxtClientFallback', 'NuxtWelcome', 'ClientOnly', 'DevOnly',
  'ServerPlaceholder', 'Icon', 'Transition', 'TransitionGroup',
  'KeepAlive', 'Teleport', 'Suspense', 'Component',
  'Head', 'Title', 'Meta', 'Link', 'Style', 'Body', 'Html', 'NoScript', 'Base',
])

const registered = new Set(
  [...readFileSync(DTS, 'utf8').matchAll(/'(\w+)': typeof/g)].map((m) => m[1]),
)

async function walk(dir) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await walk(path)))
    else if (entry.name.endsWith('.vue')) out.push(path)
  }
  return out
}

const files = await walk('app')
const bad = new Map()

for (const file of files) {
  const src = readFileSync(file, 'utf8')
  for (const [, tpl] of src.matchAll(/<template[^>]*>([\s\S]*?)<\/template>/g)) {
    // 去掉 HTML 注释，否则注释里举例的坏名字会被当成真引用
    const clean = tpl.replace(/<!--[\s\S]*?-->/g, '')
    for (const [, tag] of clean.matchAll(/<\/?([A-Z][A-Za-z0-9]*)/g)) {
      if (registered.has(tag) || BUILTIN.has(tag)) continue
      if (!bad.has(tag)) bad.set(tag, new Set())
      bad.get(tag).add(relative('.', file))
    }
  }
}

if (bad.size === 0) {
  console.log(`✔ ${files.length} 个组件文件，全部引用可解析（已注册 ${registered.size} 个）`)
  process.exit(0)
}

console.error('✖ 以下组件引用解析不到，页面上会是一块空白：\n')
for (const [tag, where] of [...bad].sort()) {
  // 猜一下正确名字：注册名里找忽略前缀后匹配的
  const guess = [...registered].find((r) => r.endsWith(tag) || r.toLowerCase() === tag.toLowerCase())
  console.error(`  <${tag} />${guess ? `  → 应该是 <${guess} />` : ''}`)
  for (const f of [...where].sort()) console.error(`      ${f}`)
}
console.error('\n提示：Nuxt 会把目录前缀拼进组件名，且重复前缀会去重。')
console.error(`用 grep -oP "'\\\\w+': typeof" ${DTS} 看全部注册名。`)
process.exit(1)
