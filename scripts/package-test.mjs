// Exercise packaging with a trusted local executable, never a downloaded file.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = (...args) => execFileSync(process.execPath, [
  fileURLToPath(new URL('./package.mjs', import.meta.url)), ...args,
], {encoding:'utf8',stdio:'pipe',windowsHide:true,timeout:100000})
const name = cli('name').trim()
const file = name + (process.platform === 'win32' ? '.exe' : '')
const source = resolve(process.argv[2] || join('dist','packages',name,file))
const target = fileURLToPath(new URL('../target/',import.meta.url))
mkdirSync(target,{recursive:true})
const dir = mkdtempSync(join(target,'test package-'))
try {
  const first = join(dir,'one')
  const second = join(dir,'two')
  cli('stage',source,first)
  const hash = cli('verify',first)
  assert.ok(hash.endsWith('  ' + file + '\n') && /^[0-9a-f]{64}  /.test(hash))
  assert.throws(() => cli('stage',source,first))
  assert.equal(cli('verify',first),hash)
  cli('stage',source,second)
  assert.equal(cli('verify',second),hash)
  appendFileSync(join(first,name,file),'corrupt')
  assert.throws(() => cli('verify',first))
  writeFileSync(join(second,name,'env.txt'),'extra')
  assert.throws(() => cli('verify',second))
  const invalid = join(dir,'invalid')
  writeFileSync(invalid,'not a program')
  assert.throws(() => cli('stage',invalid,join(dir,'bad')))
  console.log('通过独立目录启动、重复打包、拒绝覆盖、校验失败和多余文件测试')
} finally {
  rmSync(dir,{recursive:true,force:true,maxRetries:8})
}
