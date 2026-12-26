// Read only the two local file records produced by examples/plugins/zip.mjs.
// These are trusted test fixtures. The Rust host validates all uploaded archives.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { crc32, inflateRawSync } from 'node:zlib'
import { pluginZip } from '../examples/plugins/zip.mjs'

export function unpack(bytes) {
  let offset = 0
  const read = (name, limit) => {
    assert.equal(bytes.readUInt32LE(offset), 0x04034b50)
    const method = bytes.readUInt16LE(offset + 8)
    assert.ok([0,8].includes(method))
    const crc = bytes.readUInt32LE(offset + 14)
    const size = bytes.readUInt32LE(offset + 18)
    const length = bytes.readUInt32LE(offset + 22)
    assert.ok(length <= limit)
    const start = offset + 30 + bytes.readUInt16LE(offset + 26)
    assert.equal(bytes.toString('utf8', offset + 30, start), name)
    offset = start + size
    const raw = bytes.subarray(start, offset)
    const data = method ? inflateRawSync(raw, {maxOutputLength:limit}) : raw
    assert.equal(data.length, length)
    assert.equal(crc32(data), crc)
    return data
  }
  const manifest = JSON.parse(read('manifest.json', 8192))
  const wasm = read('plugin.wasm', 65536)
  assert.equal(bytes.readUInt32LE(offset), 0x02014b50)
  return {manifest, wasm, bytes}
}

export function sample(name) {
  const path = fileURLToPath(new URL('../examples/plugins/' + name + '.zip', import.meta.url))
  return {path, ...unpack(readFileSync(path))}
}

export function variant(source, {wasm = source.wasm, ...patch}, deflate = false) {
  return pluginZip({...source.manifest, ...patch}, wasm, deflate)
}
