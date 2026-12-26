// node examples/plugins/build.mjs
// 仅依赖 Node.js。可把 noteModule(...) 换成 readFileSync('my-plugin.wasm')。
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Wasm 长度和非负整数采用 LEB128，i64.const 的最后一个字节需保留符号位。
function leb(value, signed = false) {
  const bytes = []
  while (value >= (signed ? 64 : 128)) {
    bytes.push(0x80 | (value & 0x7f))
    value >>>= 7
  }
  return [...bytes, value]
}

const sized = bytes => [...leb(bytes.length), ...bytes]
const section = (id, bytes) => [id, ...sized(bytes)]

// 生成最小模块。阅读提示放在内存开头，render 返回偏移 0 和 UTF-8 字节数。
// 该示例对所有文章返回相同的提示，无需读取主程序传入的标题与路径。
export function noteModule(message) {
  const text = Buffer.from(message, 'utf8')
  if (text.length > 2048) throw Error('提示超过 2048 字节')
  const fn = [0, 0x42, ...leb(text.length, true), 0x0b] // i64.const, end
  const wasm = Buffer.from([
    0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, [1, 0x60, 2, 0x7f, 0x7f, 1, 0x7e]), // (i32, i32) -> i64
    ...section(3, [1, 0]),
    ...section(5, [1, 1, 1, 1]), // 1 页固定内存
    ...section(7, [2, ...sized(Buffer.from('memory')), 2, 0, ...sized(Buffer.from('render')), 0, 0]),
    ...section(10, [1, ...sized(fn)]),
    ...section(11, [1, 0, 0x41, 0, 0x0b, ...sized(text)]),
  ])
  if (!WebAssembly.validate(wasm)) throw Error('模块生成失败')
  return wasm
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [major, message] of [
    [1, '读到这里，哪一句最值得记下来？'],
    [2, '合上这一页之前，试着用自己的话，给今天读到的内容起一个新标题。'],
  ]) {
    const plugin = {
      id: 'ext.reading-note',
      name: '阅读小记',
      version: major + '.0.0',
      api: 1,
      slot: 'article.after-content',
      requires: [],
      wasm: noteModule(message).toString('base64'),
    }
    const target = new URL('./reading-note-v' + major + '.mjx.json', import.meta.url)
    writeFileSync(target, JSON.stringify(plugin, null, 2) + '\n')
  }
}
