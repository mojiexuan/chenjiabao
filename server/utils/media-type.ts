/** 只允许白名单媒体类型；按文件头判断，避免完全信任客户端 Content-Type。 */
export function detectMediaType(buffer: Buffer): string | null {
  if (buffer.length < 12) return null

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer.toString('ascii', 1, 4) === 'PNG' &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png'
  }

  const ascii = (start: number, end: number) => buffer.toString('ascii', start, end)

  // GIF87a / GIF89a
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif'

  // WebP: RIFF....WEBP
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'

  // WebM: EBML 1A 45 DF A3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return 'video/webm'
  }

  // ISO BMFF：AVIF / MP4 都有 ftyp box
  if (ascii(4, 8) === 'ftyp') {
    const majorBrand = ascii(8, 12)
    if (majorBrand === 'avif' || majorBrand === 'avis') return 'image/avif'

    // 兼容常见 MP4 brand；WebM 已在上方单独判断
    if (
      ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash', 'mmp4'].includes(majorBrand)
    ) {
      return 'video/mp4'
    }
  }

  return null
}
