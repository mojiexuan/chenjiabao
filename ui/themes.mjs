// Only trusted source directories are compiled. No templates, paths, CSS or
// executable code come from the database. It stores the chosen theme ID.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const slots = {
  'layouts/site': 'header body footer palette',
  'layouts/article': 'back title hero before_content prose after_content share author adjacent comments toc after_article drawer top',
  'components/header': 'name desktop search sun moon account menu close mobile',
  'components/footer': 'tagline mail nav glyphs seal year name legal',
  'components/hero': 'enso motto tagline intro primary arrow secondary signature',
}
const slotsFor = key => slots[key].split(' ')
const token = /\{\{([a-z_]+)\}\}/g
const read = file => readFileSync(file, 'utf8')
const fail = (where, message) => { throw new Error(where + ' — ' + message) }

// Names are fixed by the contract. Literals are quoted as Rust string data,
// never copied into executable positions or interpreted as format strings.
function quote(str) {
  return JSON.stringify(str).replace(/\\(\\|u[0-9a-f]{4}|[bf])/g, (m, escape) => {
    if (escape === '\\') return m
    const hex = escape === 'b' ? '8' : escape === 'f' ? 'c' : escape.slice(1)
    return '\\u{' + hex + '}'
  })
}
function template(file, fields) {
  const html = read(file)
  const names = [...html.matchAll(token)].map(m => m[1])
  if (/\{\{|\}\}/.test(html.replace(token, ''))) fail(file, '占位符格式错误')
  if (/<script\b/i.test(html)) fail(file, '主题模板不允许嵌入脚本')
  for (const name of names) if (!fields.includes(name)) fail(file, '未知插槽 ' + name)
  for (const name of fields) {
    const n = names.filter(x => x === name).length
    if (!n) fail(file, '缺少插槽 ' + name)
    if (n !== 1 && name !== 'name' && name !== 'title') fail(file, '重复插槽 ' + name)
  }
  return html
}

// Compile to straight-line string writes with one exact allocation per
// rendered component. Identical fallback blocks share a single function.
function renderer(name, type, html) {
  const parts = html.split(token)
  let bytes = 0
  const lengths = [], writes = []
  for (const [index, part] of parts.entries()) {
    if (!part) continue
    if (index % 2 === 1) {
      lengths.push('v.' + part + '.len()')
      writes.push('out.push_str(v.' + part + ');')
    } else {
      bytes += Buffer.byteLength(part)
      const chars = [...part]
      if (chars.length === 1) writes.push("out.push('\\u{" + part.codePointAt(0).toString(16) + "}');")
      else writes.push('out.push_str(' + quote(part) + ');')
    }
  }
  return "fn " + name + "(v: &" + type + "<'_>) -> String {\n" +
    'let mut out = String::with_capacity(' + [bytes, ...lengths].join(' + ') + ');\n' +
    writes.join('\n') + '\nout\n}\n'
}

export function buildThemes(directory, addStyle) {
  const ids = readdirSync(directory, {withFileTypes:true}).filter(d => d.isDirectory()).map(d => d.name).sort()
  if (!ids.includes('paper')) fail(directory, '缺少默认主题 paper')
  const blocks = {
    shell:['Shell', [...slotsFor('components/header'), 'body', 'footer', 'palette']],
    article:['Article', slotsFor('layouts/article')],
    hero:['Hero', slotsFor('components/hero')],
    footer:['Footer', slotsFor('components/footer')],
  }
  let code = ''
  for (const [type, fields] of Object.values(blocks)) {
    code += 'pub struct ' + type + "<'a> {\n" + fields.map(f => 'pub ' + f + ": &'a str,").join('\n') + '\n}\n'
  }
  const functions = new Map(), entries = []
  for (const id of ['paper', ...ids.filter(id => id !== 'paper')]) {
    const dir = join(directory, id)
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(id)) fail(dir, '主题 ID 不合法')
    const info = JSON.parse(read(join(dir, 'theme.json')))
    for (const [key, max] of [['name',32], ['description',160]]) {
      const v = info[key]
      if (typeof v !== 'string' || !v.trim() || v.length > max || /[\x00-\x1f]/.test(v)) fail(dir, key + ' 不合法')
    }
    if (!Array.isArray(info.preview) || info.preview.length !== 3 ||
        !info.preview.every(c => typeof c === 'string' && /^#[a-f0-9]{6}$/i.test(c))) fail(dir,'preview 需要三个 #rrggbb 色值')
    const source = {}
    for (const key of Object.keys(slots)) {
      const file = join(dir, key + '.html')
      const origin = existsSync(file) ? file : join(directory,'paper', key + '.html')
      source[key] = template(origin, slotsFor(key))
    }
    for (const sub of ['layouts','components']) {
      if (!existsSync(join(dir, sub))) continue
      for (const file of readdirSync(join(dir,sub))) {
        if (file.endsWith('.html') && !slots[sub + '/' + file.slice(0,-5)]) fail(dir, '未知模板 ' + file)
      }
    }
    const markup = {
      shell: source['layouts/site'].replace('{{header}}', () => source['components/header'].trimEnd()),
      article: source['layouts/article'],
      hero: source['components/hero'],
      footer: source['components/footer'],
    }
    const fields = []
    for (const [kind, html] of Object.entries(markup)) {
      const key = kind + '\0' + html
      if (!functions.has(key)) {
        const name = 'render_' + kind + '_' + functions.size
        functions.set(key, name)
        code += renderer(name, blocks[kind][0], html)
      }
      fields.push(kind + ': ' + functions.get(key))
    }
    const base = join(dir,'style.css'), plugins = join(dir,'plugins')
    const css = existsSync(base) ? [read(base)] : []
    if (existsSync(plugins)) {
      for (const file of readdirSync(plugins).filter(f => f.endsWith('.css')).sort()) {
        const plugin = file.slice(0,-4)
        const style = read(join(plugins,file))
        if (!/^[a-z][a-z0-9.-]*$/.test(plugin) || !style.includes('[data-plugin="' + plugin + '"]')) {
          fail(dir, '插件样式缺少匹配的 data-plugin 选择器 ' + file)
        }
        css.push(style)
      }
    }
    const sheet = css.length ? 'theme-' + id + '.css' : ''
    if (sheet) addStyle(sheet, css.join('\n'))
    entries.push('Theme { id: ' + quote(id) + ', name: ' + quote(info.name) +
      ', description: ' + quote(info.description) + ', preview: [' + info.preview.map(quote).join(',') +
      '], sheet: ' + quote(sheet) + ', ' + fields.join(', ') + ' }')
  }
  return code + 'pub static ALL: &[Theme] = &[\n' + entries.join(',\n') + '\n];\n'
}
