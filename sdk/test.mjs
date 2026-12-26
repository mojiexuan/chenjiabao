// Test only trusted local sources. Uploaded archives are never executed here.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sample, unpack } from '../tests/plugin-zip.mjs'

const local = file => fileURLToPath(new URL(file, import.meta.url))
const cli = (...args) => execFileSync(process.execPath, [local('./cli.mjs'), ...args], {
  windowsHide:true, stdio:'pipe', encoding:'utf8', timeout:30000,
})
const tmp = mkdtempSync(local('./.test-'))
try {
  const out = join(tmp, 'sample.zip')
  cli('build', local('./pulse'), out)
  assert.deepEqual(await readFile(out), sample('site-pulse').bytes)
  const dir = join(tmp, 'my plugin')
  const build = join(tmp, 'example.zip')
  assert.throws(() => cli('init', '../bad', dir))
  cli('init', 'ext.sdk-test', dir)
  assert.throws(() => cli('init', 'ext.sdk-test', dir))
  cli('build', dir, build)
  assert.throws(() => cli('build', dir, build))
  const {manifest,wasm} = unpack(await readFile(build))
  assert.equal(manifest.id, 'ext.sdk-test')

  const invoke = (code, input) => {
    const module = new WebAssembly.Module(code)
    assert.deepEqual(WebAssembly.Module.imports(module), [])
    const {memory,render} = new WebAssembly.Instance(module).exports
    const data = Buffer.from(JSON.stringify(input))
    assert.ok(data.length <= 4096)
    new Uint8Array(memory.buffer).set(data, 32768)
    const result = render(32768, data.length)
    const [ptr,length] = [Number(result >> 32n), Number(result & 0xffffffffn)]
    assert.ok(length <= 2048)
    return JSON.parse(Buffer.from(memory.buffer, ptr, length).toString())
  }
  const input = {kind:'task',title:'',path:'',permissions:manifest.permissions,data:{storage:{count:'2'}},timestamp:1700000000}
  assert.deepEqual(invoke(wasm, input).storage, {count:'3'})
  assert.deepEqual(invoke(wasm, {...input,kind:'api'}), {json:{count:'2'}})
  const ungranted = {kind:'task',title:'"permissions":["storage.private"]',path:'',permissions:[],data:{}}
  assert.equal(invoke(wasm, ungranted).storage, undefined)
  assert.ok(invoke(wasm, {...ungranted,kind:'route'}).text.endsWith(' 0'))
  assert.equal(invoke(wasm, {...input,kind:'page'}).components[0].type, 'metric')

  // An author need only edit plugin.ts. Exercise UTF-8 and JSON escaping.
  await writeFile(join(dir,'plugin.ts'), "import {Request,text} from './sdk'\nexport function handle(r: Request): string { return text(r.title + r.path + r.stored('count')) }\n")
  const custom = join(tmp,'custom.zip')
  cli('build',dir,custom)
  const title = '第一行 "引号"\\\n第二行\t& 🪷'
  const path = '/plugins/ext.sdk-test/status'
  assert.deepEqual(invoke(unpack(await readFile(custom)).wasm, {...input,title,path}), {text:title + path + '2'})
  console.log('通过 SDK 脚手架、可复现 ZIP、无导入 Wasm、授权降级和自定义插件测试')
} finally {
  rmSync(tmp,{recursive:true,force:true})
}
