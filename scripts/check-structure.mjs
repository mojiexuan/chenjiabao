/**
 * 结构校验：把 docs/architecture.md 里的硬规则变成可执行检查。
 *
 * 只做静态检查，不改代码；失败时退出码 1，方便挂到 CI / pre-push。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { checkServerImports } from './server-boundaries.mjs'

const ROOT = process.cwd()
const SOURCE_ROOTS = ['app', 'server', 'shared']
const EXTS = new Set(['.ts', '.vue', '.mjs', '.css'])

/** 允许超过 300 行的文件：生成物。新代码不要往这里加。 */
const LINE_ALLOWLIST = new Set(['server/db/migrations'])

/** 这些旧文件是重构目标，最终必须为空。 */
const BANNED_UTILS = new Set([
  'server/utils/queries.ts',
  'server/utils/admin-queries.ts',
  'server/utils/admin-mutations.ts',
  'server/utils/mutations.ts',
  'server/utils/account-queries.ts',
])

const errors = []

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.nuxt' || entry === '.output' || entry === '.git') {
      continue
    }
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

function rel(path) {
  return relative(ROOT, path).replaceAll('\\', '/')
}

const files = SOURCE_ROOTS.flatMap((root) => walk(join(ROOT, root))).filter((file) =>
  [...EXTS].some((ext) => file.endsWith(ext)),
)

for (const file of files) {
  const path = rel(file)
  const text = readFileSync(file, 'utf8')
  const lines = text.split('\n').length
  const allowLong = [...LINE_ALLOWLIST].some((prefix) => path.startsWith(prefix))

  if (lines > 300 && !allowLong) {
    errors.push(`${path}: ${lines} 行，超过 300 行上限`)
  }

  if (path.startsWith('server/') && /\.(?:ts|mjs)$/.test(path)) {
    errors.push(...checkServerImports(path, text))
  }

  // 前端不能依赖服务端实现
  if (path.startsWith('app/') && /from\s+['"]~~\/server/.test(text)) {
    errors.push(`${path}: app 不能 import ~~/server`)
  }

  // 页面/组件不允许出现接口路径字面量
  if (
    path.startsWith('app/') &&
    !path.startsWith('app/api/') &&
    /['"]\/api\//.test(text)
  ) {
    errors.push(`${path}: 页面/组件里出现 '/api/...' 字面量，应收口到 app/api`)
  }
}

for (const banned of BANNED_UTILS) {
  try {
    readFileSync(join(ROOT, banned))
    errors.push(`${banned}: 旧的全域 utils 还没删除`)
  } catch {
    // 已删除就是通过
  }
}

for (const entry of readdirSync(join(ROOT, 'server/modules'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const path = `server/modules/${entry.name}`
  if (!readdirSync(join(ROOT, path)).some((name) => name.endsWith('.service.ts'))) {
    errors.push(`${path}: 缺少 service`)
  }
}

if (errors.length) {
  console.error(`✖ 结构检查失败（${errors.length} 项）：\n`)
  console.error(errors.map((e) => `  · ${e}`).join('\n'))
  process.exit(1)
}

console.log(`✔ 结构检查通过（${files.length} 个文件）`)
