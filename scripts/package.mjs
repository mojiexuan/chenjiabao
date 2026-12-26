// Native builds only. All operations are local. Only build and stage execute
// the supplied program, in an empty working directory without project secrets.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const windows = process.platform === 'win32'
const target = windows ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-musl'
const suffix = windows ? '.exe' : ''
const manifest = readFileSync(join(root,'Cargo.toml'),'utf8')
const version = manifest.match(/^version\s*=\s*"(\d+\.\d+\.\d+)"\s*$/m)?.[1]
const name = 'chenjiabao-v' + version + '-' + target
const binary = name + suffix
const checksum = name + '.sha256'
const sha = bytes => createHash('sha256').update(bytes).digest('hex') + '  ' + binary + '\n'

function check(condition, message) {
  if (!condition) throw Error(message)
}

// Read the PE32+ import directory. System DLLs remain dynamic, but the
// program must not depend on a separately installed Visual C++ runtime.
function checkWindows(bytes) {
  const pe = bytes.readUInt32LE(60)
  check(bytes.readUInt16LE(0) === 0x5a4d && bytes.readUInt32LE(pe) === 0x4550 &&
    bytes.readUInt16LE(pe+4) === 0x8664 && bytes.readUInt16LE(pe+24) === 0x20b,
  '需要 Windows x64 PE32+ 程序')
  const sections = pe + 24 + bytes.readUInt16LE(pe+20)
  const count = bytes.readUInt16LE(pe+6)
  function offset(address) {
    for (let i = 0; i < count; ++i) {
      const section = sections + i * 40
      const delta = address - bytes.readUInt32LE(section+12)
      if (delta >= 0 && delta < bytes.readUInt32LE(section+16)) {
        return bytes.readUInt32LE(section+20) + delta
      }
    }
    throw Error('Windows 导入表地址无效')
  }
  const start = offset(bytes.readUInt32LE(pe+24+120))
  for (let pos = start; ; pos += 20) {
    const rva = bytes.readUInt32LE(pos+12)
    if (!rva) {
      check(pos > start, 'Windows 导入表为空')
      return
    }
    const at = offset(rva)
    const end = bytes.indexOf(0, at)
    check(end > at && end - at < 256, 'Windows DLL 名称无效')
    const dll = bytes.toString('ascii', at, end)
    check(!/^(?:vcruntime|msvcp|msvcr\d|ucrtbase|api-ms-win-crt-)/i.test(dll),
      '检测到动态运行库 ' + dll + '，请使用 +crt-static 重新构建')
  }
}

function checkLinux(bytes) {
  check(bytes.readUInt32BE(0) === 0x7f454c46 && bytes[4] === 2 &&
    bytes[5] === 1 && bytes.readUInt16LE(18) === 62, '需要 Linux x86-64 ELF 程序')
  const start = Number(bytes.readBigUInt64LE(32))
  const size = bytes.readUInt16LE(54)
  const count = bytes.readUInt16LE(56)
  check(size >= 56 && count && start + count * size <= bytes.length, 'ELF 程序头无效')
  for (let i = 0; i < count; ++i) {
    const pos = start + size * i
    const type = bytes.readUInt32LE(pos)
    check(type !== 3, 'ELF 程序包含动态解释器')
    if (type !== 2) continue
    // Static PIE can contain a PT_DYNAMIC segment, but no DT_NEEDED tags.
    const offset = Number(bytes.readBigUInt64LE(pos+8))
    const length = Number(bytes.readBigUInt64LE(pos+32))
    check(offset + length <= bytes.length && length % 16 === 0, 'ELF 动态段无效')
    for (let p = offset; p < offset + length; p += 16) {
      const tag = bytes.readBigUInt64LE(p)
      if (tag === 0n) break
      check(tag !== 1n, 'ELF 程序依赖动态库')
    }
  }
}

function readBinary(path) {
  check(lstatSync(path).isFile(), '程序应为普通文件')
  const bytes = readFileSync(path)
  if (windows) checkWindows(bytes)
  else checkLinux(bytes)
  return bytes
}

function smoke(exe, cwd) {
  const env = windows ? {SystemRoot:process.env.SystemRoot} : {}
  const run = arg => execFileSync(exe, [arg], {
    cwd, env, windowsHide:true, encoding:'utf8', timeout:30000,
  })
  check(run('--version').trim() === 'chenjiabao ' + version, '程序和 Cargo.toml 版本不一致')
  check(/^enabled\tcontent\t/m.test(run('--list-plugins')), '离线插件清单异常')
  check(/^paper\t/m.test(run('--list-themes')), '离线主题清单异常')
}

function verify(dir) {
  check(lstatSync(dir).isDirectory() && readdirSync(dir).length === 2, '目录只能包含程序和校验文件')
  const expected = sha(readBinary(join(dir,binary)))
  const file = join(dir,checksum)
  check(lstatSync(file).isFile() && readFileSync(file,'utf8') === expected, 'SHA-256 校验失败')
  return expected
}

// Windows can hold an image mapping briefly after a smoke process exits.
async function afterExit(operation) {
  for (let attempt = 0; ; ++attempt) {
    try {
      return operation()
    } catch (error) {
      if (!windows || attempt >= 8 || !['EPERM','EBUSY','EACCES'].includes(error.code)) throw error
      await sleep((attempt + 1) * 100)
    }
  }
}

async function stage(source, parent) {
  const output = join(parent,name)
  check(!existsSync(output), '同版本目标目录已存在，请换用新输出目录')
  const bytes = readBinary(source)
  mkdirSync(parent, {recursive:true})
  const temp = mkdtempSync(join(parent,'.package-'))
  const exe = join(temp,binary)
  const sums = join(temp,checksum)
  const empty = join(temp,'smoke')
  try {
    writeFileSync(exe, bytes, {flag:'wx',mode:0o755})
    mkdirSync(empty)
    smoke(exe, empty)
    await afterExit(() => rmdirSync(empty))
    writeFileSync(sums, sha(bytes), {flag:'wx'})
    verify(temp)
    await afterExit(() => renameSync(temp, output))
  } catch (error) {
    // Clean up only the two files created here. Never recursively remove
    // a user-provided path or an existing package directory.
    try {
      for (const file of [exe, sums]) if (existsSync(file)) await afterExit(() => unlinkSync(file))
      if (existsSync(empty)) await afterExit(() => rmdirSync(empty))
      await afterExit(() => rmdirSync(temp))
    } catch {
      console.error('未能清理暂存目录 ' + temp)
    }
    throw error
  }
  console.log(output)
  process.stdout.write(sha(bytes))
}

function build() {
  const env = {...process.env, SQLX_OFFLINE:'true'}
  delete env.RUSTFLAGS
  delete env.CARGO_ENCODED_RUSTFLAGS
  if (windows) {
    env.CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS = '-C target-feature=+crt-static'
  } else {
    env.CC_x86_64_unknown_linux_musl = 'musl-gcc'
    env.CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER = 'musl-gcc'
  }
  const dir = join(root,'target')
  execFileSync('cargo', ['build','--locked','--release','--target',target,'--target-dir',dir], {
    cwd:root,env,stdio:'inherit',windowsHide:true,
  })
  return join(dir,target,'release','chenjiabao' + suffix)
}

try {
  check(version && process.arch === 'x64' && (windows || process.platform === 'linux'),
    '需要稳定版本和原生 x64 Windows 或 Linux 构建机')
  const [command, ...args] = process.argv.slice(2)
  const parent = resolve((command === 'stage' ? args[1] : args[0]) || join(root,'dist/packages'))
  if (command === 'name' && !args.length) console.log(name)
  else if (command === 'verify' && args.length <= 1) process.stdout.write(verify(join(parent,name)))
  else if (command === 'stage' && [1,2].includes(args.length)) await stage(resolve(args[0]),parent)
  else if (command === 'build' && args.length <= 1) await stage(build(),parent)
  else throw Error('用法 node scripts/package.mjs build [输出根目录] | stage 程序 [输出根目录] | verify [输出根目录] | name')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
