// Local development only. The host does not invoke this CLI or install npm packages.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, rmdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const local = file => fileURLToPath(new URL(file, import.meta.url))
const template = file => local('./pulse/' + file)

function init(id, dir = id) {
  if (!/^ext\.[a-z][a-z0-9-]{0,35}$/.test(id)) throw Error('请指定合法插件 ID，例如 ext.my-pulse')
  const manifest = JSON.parse(readFileSync(template('manifest.json'), 'utf8'))
  mkdirSync(dir)
  writeFileSync(join(dir,'manifest.json'), JSON.stringify({...manifest, id, name:id}, null, 2) + '\n', { flag:'wx' })
  for (const file of ['entry.ts','sdk.ts','plugin.ts']) copyFileSync(template(file), join(dir, file))
  console.log('已生成插件项目 ' + resolve(dir))
}

async function build(dir, output) {
  const asc = local('./node_modules/assemblyscript/bin/asc.js')
  if (!existsSync(asc)) throw Error('请先执行 npm --prefix sdk ci')
  if (!output.toLowerCase().endsWith('.zip')) throw Error('请指定新的 .zip 文件名')
  if (existsSync(output)) throw Error('目标文件已存在，请换用新文件名')
  const tmp = mkdtempSync(join(resolve(dir), '.build-'))
  const wasm = join(tmp, 'plugin.wasm')
  try {
    // The first 36 KiB stay clear of static data and the stub allocator.
    execFileSync(process.execPath, [
      asc, 'entry.ts', '--runtime', 'stub', '--memoryBase', '36864',
      '--use', 'abort=', '--noAssert', '--exportStart', '__sdk_initialize', '-Oz', '--outFile', wasm,
    ], {cwd:dir, stdio:'inherit', windowsHide:true})
    // Each call has fresh memory. Initialize the stub allocator inside the
    // single budgeted render call, never through a module start section.
    const {default: binaryen} = await import('assemblyscript/binaryen')
    const mod = binaryen.readBinary(readFileSync(wasm))
    try {
      const init = mod.getExport('__sdk_initialize')
      if (init) {
        const render = binaryen.getExportInfo(mod.getExport('render')).value
        const initialize = binaryen.getExportInfo(init).value
        const {i32, i64, none, createType} = binaryen
        const body = mod.block(null, [
          mod.call(initialize, [], none),
          mod.call(render, [mod.local.get(0,i32), mod.local.get(1,i32)], i64),
        ], i64)
        mod.removeExport('__sdk_initialize')
        mod.removeExport('render')
        mod.addFunction('sdk_render', createType([i32,i32]), i64, [], body)
        mod.addFunctionExport('sdk_render', 'render')
        writeFileSync(wasm, mod.emitBinary())
      }
    } finally {
      mod.dispose()
    }
    execFileSync(process.execPath, [
      local('../examples/plugins/pack.mjs'), join(dir, 'manifest.json'), wasm, output,
    ], {stdio:'inherit', windowsHide:true})
  } finally {
    if (existsSync(wasm)) unlinkSync(wasm)
    rmdirSync(tmp)
  }
}

const [command, ...args] = process.argv.slice(2)
try {
  if (command === 'init' && [1,2].includes(args.length)) init(...args)
  else if (command === 'build' && args.length === 2) await build(...args)
  else throw Error('用法 node sdk/cli.mjs init ext.my-pulse [项目目录] 或 build 项目目录 输出.zip')
} catch (error) {
  if (error.status == null) console.error(error.message)
  process.exitCode = 1
}
