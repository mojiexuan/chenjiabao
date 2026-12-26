// Only this adapter knows the host's pointer and byte-length convention.
import { Request } from './sdk'
import { handle } from './plugin'

export function render(pointer: usize, length: i32): u64 {
  const input = String.UTF8.decodeUnsafe(pointer, length)
  const response = handle(new Request(input))
  if (!response.length) return 0
  const bytes = String.UTF8.encode(response)
  return (u64(changetype<usize>(bytes)) << 32) | u64(bytes.byteLength)
}
