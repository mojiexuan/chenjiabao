// node examples/plugins/pack.mjs manifest.json plugin.wasm output.zip
import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { pluginZip } from './zip.mjs'

const native = new Set([
  'cache', 'search.postgres', 'content', 'site', 'account', 'admin', 'syndication',
  'comments', 'gallery', 'links', 'toolbox', 'article.copy-code', 'article.related',
])
const slots = ['home.after-hero', 'article.before-content', 'article.after-content', 'article.after-article']
const permissions = new Set([
  'data.site', 'data.posts', 'ui.components', 'admin.page', 'events.posts', 'events.comments', 'events.links',
  'routes.public', 'storage.private', 'tasks.interval', 'override.share',
])
const validId = id => typeof id === 'string' && /^ext\.[a-z][a-z0-9-]{0,35}$/.test(id)

function read(path, limit) {
  const stat = statSync(path)
  if (!stat.isFile() || !stat.size || stat.size > limit * 1024) {
    throw Error(path + ' 必须是非空文件，最大 ' + limit + ' KiB')
  }
  return readFileSync(path)
}

function manifest(path) {
  const data = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(read(path, 8)))
  const fields = ['id','name','version','api','slot','requires']
  if (data?.api === 2) {
    fields.push('permissions')
    if (Object.hasOwn(data, 'routes')) fields.push('routes')
    if (Object.hasOwn(data, 'intervalSeconds')) fields.push('intervalSeconds')
  }
  if (!data || Object.keys(data).length !== fields.length || !fields.every(k => Object.hasOwn(data, k))) {
    throw Error('清单须且仅须包含 ' + fields.join('、'))
  }
  const { id, name, version, api, slot, requires } = data
  if (!validId(id)) throw Error('插件标识应为 ext. 前缀加小写字母开头的名称，总长最多 40 字符')
  if (typeof name !== 'string' || !name.isWellFormed() || !name.trim() || [...name].length > 48 || /\p{Cc}/u.test(name)) {
    throw Error('插件名应为 1 至 48 个可显示字符')
  }
  if (typeof version !== 'string' || version.split('.').length !== 3 ||
      !version.split('.').every(v => /^(0|[1-9][0-9]{0,19})$/.test(v) && BigInt(v) < 2n ** 64n)) {
    throw Error('请使用 1.0.0 这样的稳定版本号')
  }
  if (![1,2].includes(api) || !(slots.includes(slot) || (api === 2 && ['none','article.share'].includes(slot)))) {
    throw Error('不支持指定的 API 版本或展示位置')
  }
  if (!Array.isArray(requires) || requires.length > 8 || requires.length !== new Set(requires).size ||
      requires.some(dep => dep === id || !(validId(dep) || native.has(dep)))) {
    throw Error('插件依赖无效、重复或超过 8 项')
  }
  const info = { id, name:name.trim(), version, api, slot, requires }
  if (api === 2) {
    const requested = data.permissions
    if (!Array.isArray(requested) || requested.length !== new Set(requested).size ||
        requested.some(key => !permissions.has(key))) throw Error('插件权限无效或重复')
    info.permissions = requested
    if (requested.includes('override.share') !== (slot === 'article.share')) {
      throw Error('article.share 与 override.share 必须同时声明')
    }
    const { routes, intervalSeconds } = data
    if (requested.includes('routes.public') !== Object.hasOwn(data,'routes') ||
        (routes !== undefined && (!Array.isArray(routes) || routes.length < 1 || routes.length > 4 ||
         new Set(routes).size !== routes.length || routes.some(key => typeof key !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(key))))) {
      throw Error('routes.public 需要 1 至 4 个不同的合法路由名称')
    }
    if (requested.includes('tasks.interval') !== Object.hasOwn(data,'intervalSeconds') ||
        (intervalSeconds !== undefined && (!Number.isInteger(intervalSeconds) || intervalSeconds < 60 || intervalSeconds > 86400))) {
      throw Error('tasks.interval 需要 60 至 86400 秒的间隔')
    }
    if (routes) info.routes = routes
    if (intervalSeconds) info.intervalSeconds = intervalSeconds
  }
  return info
}

// Called only after the platform's binary parser accepted the module.
// Inspect section headers without instantiating untrusted code.
function hasStart(wasm) {
  for (let i = 8; i < wasm.length;) {
    if (wasm[i++] === 8) return true
    let size = 0, shift = 0, byte
    do {
      byte = wasm[i++]
      size += (byte & 127) * 2 ** shift
      shift += 7
    } while (byte & 128)
    i += size
  }
  return false
}

function pack(args) {
  if (args.length !== 3) throw Error('用法 node examples/plugins/pack.mjs manifest.json plugin.wasm output.zip')
  const [metadata, binary, output] = args
  if (!output.toLowerCase().endsWith('.zip')) throw Error('插件包文件名必须以 .zip 结尾')
  const fields = manifest(metadata)
  const wasm = read(binary, 64)
  // 仅检查模块结构。打包时不实例化模块，也不运行插件代码。
  const module = new WebAssembly.Module(wasm)
  if (hasStart(wasm)) throw Error('插件不能使用 Wasm 启动函数')
  const exports = WebAssembly.Module.exports(module)
  if (WebAssembly.Module.imports(module).length ||
      !exports.some(e => e.name === 'memory' && e.kind === 'memory') ||
      !exports.some(e => e.name === 'render' && e.kind === 'function')) {
    throw Error('插件不能包含导入项，必须导出 memory 和 render')
  }
  const zip = pluginZip(fields, wasm)
  if (zip.length > 96 * 1024) throw Error('插件包超过 96 KiB')
  writeFileSync(output, zip, {flag:'wx'})
  console.log(createHash('sha256').update(zip).digest('hex'))
}

try {
  pack(process.argv.slice(2))
} catch (error) {
  console.error(error.code === 'EEXIST' ? '目标文件已存在，请换用新文件名' : error.message)
  process.exitCode = 1
}
