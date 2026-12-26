// ZIP32 双文件包。固定文件顺序和时间戳，默认不压缩，便于核对打包结果。
// 仅在本地工具中生成归档，不在这里解压外部文件。
import { crc32, deflateRawSync } from 'node:zlib'

export function pluginZip(manifest, wasm, deflate = false) {
  const files = [
    ['manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n')],
    ['plugin.wasm', wasm],
  ]
  return zipFiles(files, deflate)
}

export function zipFiles(files, deflate = false) {
  const local = [], directory = []
  let offset = 0
  for (const [name, bytes] of files) {
    const filename = Buffer.from(name)
    const data = deflate ? deflateRawSync(bytes) : bytes
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0) // local file header
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x800, 6) // UTF-8
    header.writeUInt16LE(deflate ? 8 : 0, 8)
    header.writeUInt16LE(33, 12) // 1980-01-01
    header.writeUInt32LE(crc32(bytes), 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(filename.length, 26)
    local.push(header, filename, data)

    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0) // central directory entry
    entry.writeUInt16LE(20, 4)
    header.copy(entry, 6, 4, 30)
    entry.writeUInt32LE(offset, 42)
    directory.push(entry, filename)
    offset += header.length + filename.length + data.length
  }
  const central = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0) // end of central directory
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, central, end])
}
