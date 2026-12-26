// AssemblyScript helpers for host-generated compact API 2 JSON. The host
// always validates outputs. This is not a parser for arbitrary user JSON.
function stringField(raw: string, key: string, start: i32 = 0, fallback: string = ''): string {
  const marker = '"' + key + '":"'
  const at = raw.indexOf(marker, start)
  if (at < 0) return fallback
  let offset = at + marker.length
  let result = ''
  for (let i = offset; i < raw.length; ++i) {
    const c = raw.charCodeAt(i)
    if (c == 34) return result + raw.substring(offset, i)
    if (c != 92) continue
    result += raw.substring(offset, i)
    const escape = raw.charAt(++i)
    if (escape == 'u') {
      result += String.fromCharCode(I32.parseInt(raw.substring(i + 1, i + 5), 16))
      i += 4
    } else if (escape == 'n') result += '\n'
    else if (escape == 'r') result += '\r'
    else if (escape == 't') result += '\t'
    else if (escape == 'f') result += '\f'
    else if (escape == 'b') result += '\b'
    else result += escape
    offset = i + 1
  }
  return fallback
}

export class Request {
  kind: string

  constructor(public raw: string) {
    this.kind = stringField(raw, 'kind')
  }

  get title(): string { return stringField(this.raw, 'title') }
  get path(): string { return stringField(this.raw, 'path') }
  get topic(): string { return this.kind == 'event' ? stringField(this.raw, 'topic') : '' }

  allows(permission: string): bool {
    const start = this.raw.indexOf('"permissions":[')
    return start >= 0 && this.raw.substring(start, this.raw.indexOf(']', start)).includes('"' + permission + '"')
  }

  stored(key: string, fallback: string = ''): string {
    const start = this.raw.indexOf('"storage":{')
    return start < 0 ? fallback : stringField(this.raw, key, start + 11, fallback)
  }
}

export function quote(value: string): string {
  let result = '"'
  let offset = 0
  for (let i = 0; i < value.length; ++i) {
    const c = value.charCodeAt(i)
    if (c >= 32 && c != 34 && c != 92) continue
    result += value.substring(offset, i)
    if (c < 32) result += '\\u' + c.toString(16).padStart(4, '0')
    else result += '\\' + value.charAt(i)
    offset = i + 1
  }
  return result + value.substring(offset) + '"'
}

export function text(value: string): string {
  return '{"text":' + quote(value) + '}'
}

export function metric(label: string, value: string): string {
  return '{"components":[{"type":"metric","label":' + quote(label) + ',"value":' + quote(value) + '}]}'
}

// save() returns a complete replacement, so omitted keys are removed.
export class Fields {
  private pairs: string = ''

  set(key: string, value: string): Fields {
    if (this.pairs.length) this.pairs += ','
    this.pairs += quote(key) + ':' + quote(value)
    return this
  }

  json(): string { return '{"json":{' + this.pairs + '}}' }

  save(note: string = ''): string {
    return '{"storage":{' + this.pairs + '},"text":' + quote(note) + '}'
  }
}
