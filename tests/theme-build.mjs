// Exercise the same generator Cargo uses, with temporary developer-supplied themes.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildThemes } from '../ui/themes.mjs'

const root = mkdtempSync(join(tmpdir(), 'mjx-themes-'))
const child = join(root, 'sample')
const build = () => {
  const css = new Map()
  const code = buildThemes(root, (file, data) => css.set(file, data))
  return { code, css }
}
try {
  cpSync(new URL('../themes/paper', import.meta.url), join(root,'paper'), {recursive:true})
  for (const sub of ['layouts', 'components', 'plugins']) mkdirSync(join(child,sub), {recursive:true})
  const manifest = { name:'测试 "主题"', description:'按需替换组件', preview:['#ffffff','#202020','#025aca'] }
  const metadata = join(child, 'theme.json')
  writeFileSync(metadata, JSON.stringify(manifest))
  const original = build()
  // A metadata-only theme reuses all four base renderers.
  assert.equal(original.css.size, 0)
  assert.equal(original.code.match(/fn render_/g).length, 4)
  const site = join(child, 'layouts/site.html')
  const hero = join(child, 'components/hero.html')
  const plugin = join(child, 'plugins/comments.css')
  writeFileSync(site, '{{header}}<main id="main">{{body}}</main>{{footer}}{{palette}}')
  writeFileSync(hero, '<div class="custom">' + readFileSync(join(root,'paper/components/hero.html'),'utf8') + '</div>')
  writeFileSync(join(child,'style.css'), ':root { --accent: red }')
  writeFileSync(plugin, '[data-plugin="comments"] { color: var(--accent) }')
  const custom = build()
  assert.equal(custom.code.match(/fn render_/g).length, 6)
  assert.ok(custom.css.get('theme-sample.css').endsWith(readFileSync(plugin,'utf8')))
  const valid = readFileSync(site,'utf8')
  for (const [invalid, reason] of [
    [valid.replace('{{body}}',''), /缺少插槽/],
    [valid + '{{body}}', /重复插槽/],
    [valid + '{{user}}', /未知插槽/],
    [valid + '{{html!}}', /占位符格式错误/],
    [valid + '<script>alert(1)</script>', /脚本/],
  ]) {
    writeFileSync(site, invalid)
    assert.throws(build, reason)
  }
  writeFileSync(site, valid)
  writeFileSync(plugin, '[data-plugin="gallery"] {color: var(--accent)}')
  assert.throws(build, /data-plugin/)
  writeFileSync(metadata, JSON.stringify({...manifest,preview:['#123456','black;','red']}))
  assert.throws(build, /preview/)
  console.log('通过模板继承、覆盖、插件样式和构建校验测试')
} finally {
  rmSync(root, {recursive:true,force:true})
}
