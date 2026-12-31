// 扩展 API 的黑盒测试。复用 API 1 的上传、版本和审计断言，仅运行在临时数据库。
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { noteModule } from '../examples/plugins/build.mjs'
import { sample, variant } from './plugin-zip.mjs'
import { testOutbox } from './reliability.mjs'

const path = '/admin/plugins/packages'
const example = sample('site-digest')
const digest = example.manifest
const {id} = digest
const detail = path + '/' + id
const fields = ['site', 'posts', 'components', 'admin', 'event_posts', 'event_comments', 'event_links']
const all = Object.fromEntries(fields.map(key => ['grant_' + key, '1']))
const bundle = patch => variant(example, patch)
const constant = value => noteModule(JSON.stringify(value))
const permission = {action:'permissions', id}
const remove = {action:'uninstall', id, confirm:'1'}

// One-page Wasm fixture returning {"text":"<input>"}. It copies bytes from
// the supplied ptr/len and prefixes every " or \ with a backslash.
const probe = 'ext.input'
const echo = 'AGFzbQEAAAABBwFgAn9/AX4DAgEABQMBAAEHEwIGbWVtb3J5AgAGcmVuZGVyAAAKXgFcAQN/QQkhAwNAIAAgAmotAAAhBCAEQSJGIARB3ABGcgRAIANB3AA6AAAgA0EBaiEDCyADIAQ6AAAgA0EBaiEDIAJBAWoiAiABSQ0ACyADQaL6ATsBACADQQJqrQsLDwEAQQALCXsidGV4dCI6IgAlBG5hbWUCEgEABQABcAEBbgIBaQMBbwQBYwMKAQABAAVhZ2Fpbg=='
const block = (page, plugin = id) => page.split('data-extension="' + plugin + '"')[1]?.split('</aside>')[0] || ''
const decode = text => JSON.parse(text.match(/\{&quot;kind&quot;[^<]*\}/)[0]
  .replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'))
const topics = page => [...page.matchAll(/\bdata-topic="([^"]+)"/g)].map(match => match[1])

async function receipts(panel, count, ready = () => true) {
  const deadline = Date.now() + 5000
  do {
    const page = await panel()
    const current = topics(page)
    if (current.length >= count && ready(current)) return page
    await sleep(50)
  } while (Date.now() < deadline)
  assert.fail('未收到预期的事件记录 ' + count)
}

export async function testExtensions({pool, request, restart, withReplica, admin, visitor, owner, upload, inspect, submit}) {
  const auth = {headers:admin.headers}
  const panel = () => request(path, 200, auth)
  const home = () => request('/', 200, auth)
  // A slow cold query can intentionally omit the optional post summary.
  // Retry missing data only. Wrong entries or excess grants must fail immediately.
  const withPosts = async () => {
    const deadline = Date.now() + 3000
    do {
      const html = await home()
      if (decode(block(html, probe)).data.posts) return html
      await sleep(50)
    } while (Date.now() < deadline)
    assert.fail('未获取已授权的文章摘要')
  }
  const send = (url, body, method = 'POST') => request('/api/' + url, 200, {
    method, headers:{authorization:'Bearer ' + owner.token, 'content-type':'application/json'},
    body:JSON.stringify(body),
  })
  const component = constant({components:[{type:'card', title:'示例', text:'主程序校验权限'}]})
  for (const patch of [
    {api:1}, {permissions:undefined}, {permissions:null}, {permissions:['data.users']},
    {permissions:['data.site','data.site']}, {permissions:['ui.components'], grants:['ui.components']},
    {permissions:[], wasm:component}, {wasm:constant({components:[{type:'link', label:'后台', href:'/admin'}]})},
    {wasm:constant({text:'<em>', html:'<em>'})},
  ]) await upload(bundle(patch), 400)

  // A declared permission allows the synthetic preview, never the actual output.
  const first = await inspect(bundle({permissions:['ui.components'], wasm:component}), 'install')
  await submit({...first, grant_posts:'1'}, 400)
  await submit({...first, grant_components:'yes'}, 400)
  await submit({...first, grant_unknown:'1'}, 400)
  await submit(first)
  assert.equal(block(await home()), '')
  assert.match(await panel(), /data-package-id="ext\.site-digest"[^>]*data-state="quarantined"/)
  await submit({...permission, grant_admin:'1'}, 400)
  await submit({...permission, grant_components:'1'}, 403, visitor)
  await submit({...permission, grant_components:'1', _csrf:''}, 403)
  const revision = (await panel()).match(/name="revision" value="(\d+)"/)[1]
  const duplicate = new URLSearchParams({...permission, revision, _csrf:admin.csrf, grant_components:'1'})
  duplicate.append('grant_components', '1')
  await request(path, 400, {...auth, method:'POST', body:duplicate})
  await submit({...permission, grant_components:'1'})
  assert.ok(block(await home()).includes('主程序校验权限'))
  await submit({...permission, revision:0}, 409)
  await submit({id, action:'disable', grant_components:'1'}, 400)

  // Existing approvals are shown on upgrade. Unchecking all must revoke all.
  const upgrade = await inspect(bundle({version:'2.0.0'}), 'upgrade', ['grant_components'])
  await submit(upgrade)
  assert.ok(block(await home()).includes('翻翻文章归档'))
  assert.ok(!(await panel()).includes('data-admin-page'))
  await request(detail, 404, auth)
  await submit({...permission, ...all})
  await request(detail, 303)
  await request(detail, 403, {headers:visitor.headers})
  const page = await request(detail, 200, auth)
  for (const type of ['card','metric','notice','link']) assert.ok(page.includes('data-component="' + type + '"'))
  assert.ok(page.includes('SuiteSite'))
  assert.ok(!(await request('/posts/center-post')).includes('data-extension="' + id + '"'))

  // The second guest shares a render batch with a fully authorized plugin.
  // No projected data, cookies or credentials may cross into its input.
  const input = await inspect(bundle({id:probe, wasm:Buffer.from(echo, 'base64')}), 'install')
  await submit(input)
  assert.deepEqual(decode(block(await home(), probe)), {
    kind:'page', title:'SuiteSite', path:'/', permissions:[], data:{},
  })
  await submit({...permission, id:probe, grant_site:'1'})
  await send('admin/settings', {siteDescription:'公开简介', analyticsScript:'private-tracker'}, 'PUT')
  const site = {name:'SuiteSite', description:'公开简介'}
  assert.deepEqual(decode(block(await home(), probe)).data, {site})
  await submit({...permission, id:probe, ...all})
  const latest = {title:'新文章 <b>"&', slug:'published-title', content:'private-body', status:'published'}
  const created = await send('admin/posts', latest)
  await send('admin/posts', {...latest, title:'private-draft', slug:'private-draft', status:'draft'})
  await send('admin/posts', {...latest, title:'private-future', slug:'private-future', publishedAt:'2099-01-01T00:00:00Z'})
  const rendered = await withPosts()
  const output = block(rendered)
  assert.match(output, /新文章 &lt;b&gt;&quot;&amp;/)
  assert.doesNotMatch(output, /<b>|private-|data-component="metric"/)
  const projected = decode(block(rendered, probe))
  assert.deepEqual(projected.permissions.sort(), [...digest.permissions].sort())
  const {rows:posts} = await pool.query("SELECT title, '/posts/'||slug AS path FROM posts WHERE status='published' AND published_at<=now() ORDER BY published_at DESC,id DESC LIMIT 5")
  assert.equal(posts.length, 5)
  assert.equal(posts[0].title, latest.title)
  assert.deepEqual(projected.data, {site, posts})
  assert.deepEqual(decode(await request(path + '/' + probe, 200, auth)), {
    kind:'admin', title:digest.name, path:path + '/' + probe, permissions:digest.permissions, data:{site, posts},
  })

  await request('/api/comments', 200, {
    method:'POST', headers:{'content-type':'application/json', 'x-auth-mode':'bearer'},
    body:JSON.stringify({postId:created.id, content:'private-comment', authorName:'private-guest', authorEmail:'private@example.invalid'}),
  })
  const comments = async () => (await pool.query('SELECT id FROM comments WHERE post_id=$1 ORDER BY id', [created.id])).rows
  const [parent] = await comments()
  await send('admin/comments/reply', {postId:created.id, parentId:parent.id, content:'private-reply'})
  const [, reply] = await comments()
  await send('links', {name:'私密名称', url:'https://example.invalid/apply', description:'private-intro', contactEmail:'private@example.invalid'})
  const history = await receipts(panel, 12)
  assert.ok(history.includes('收到新评论') && history.includes('收到友链申请') && history.includes('文章已变更'))
  assert.doesNotMatch(history, /private-|私密名称|private@example\.invalid/)
  const seen = history.match(/\{&quot;kind&quot;[^<]*\}/g).map(decode)
  assert.equal(seen.length, 6)
  for (const message of seen) {
    assert.deepEqual(message.data, {})
    assert.equal(message.kind, 'event')
    assert.equal(message.path + message.title, '')
  }
  assert.deepEqual(seen.find(v => v.event.topic === 'links.submitted').event, {topic:'links.submitted'})
  assert.deepEqual(seen.map(v => v.event).filter(e => e.topic === 'comments.created'), [
    {topic:'comments.created', id:reply.id, postId:created.id, approved:true},
    {topic:'comments.created', id:parent.id, postId:created.id, approved:false},
  ])
  for (const route of ['/api/settings', '/api/admin/settings']) {
    const settings = await request(route, 200, auth)
    assert.ok(!Object.keys(settings).some(key => key.startsWith('pluginEvents.')))
  }

  const active = await restart({CMS_THEME:'jade'})
  assert.match(active(), /^enabled\text\.site-digest\t2\.0\.0\tapi=2\twasm\t/m)
  assert.deepEqual(topics(await panel()), topics(history))
  assert.deepEqual(decode(block(await withPosts(), probe)).data, projected.data)
  await submit({...remove, id:probe})

  // A failed ledger reset must not publish the new grants or discard past receipts.
  await pool.query("ALTER TABLE site_settings ADD CONSTRAINT reject_ledger CHECK (key NOT LIKE 'pluginEvents.%') NOT VALID")
  try {
    await submit({...permission, grant_event_comments:'1'}, 500)
    await request(detail, 200, auth)
    assert.deepEqual(topics(await panel()), topics(history).slice(-6))
  } finally {
    await pool.query('ALTER TABLE site_settings DROP CONSTRAINT reject_ledger')
  }
  for (let n = 0; n < 6; n++) await send('admin/posts/' + created.id + '/toggle', {field:'featured'})
  const capped = await receipts(panel, 10, rows => rows.indexOf('links.submitted') === 6)
  assert.equal(topics(capped).length, 10)
  await submit({...permission, grant_event_comments:'1'})
  await request(detail, 404, auth)
  assert.ok(!block(await home()).includes('data-component='))
  assert.deepEqual(topics(await panel()), [])
  await send('admin/posts/' + created.id + '/toggle', {field:'featured'})
  await send('comments', {postId:created.id, content:'只订阅新评论'})
  assert.deepEqual(topics(await receipts(panel, 1)), ['comments.created'])
  await submit({...permission, ...all})
  await testOutbox({pool, request, owner, restart, withReplica, submit, permission, created, parent})
  await submit({action:'disable', id})
  assert.equal(block(await home()), '')
  assert.deepEqual(topics(await panel()), [])
  await submit(remove)

  // A plugin may expose only a private admin page.
  const backend = await inspect(bundle({slot:'none', permissions:['admin.page']}), 'install')
  await submit({...backend, grant_admin:'1'})
  assert.equal(block(await home()), '')
  await request(detail, 200, auth)
  const saved = (await pool.query("SELECT value FROM site_settings WHERE key='pluginPackages'")).rows[0].value
  const tampered = JSON.parse(saved)
  tampered[id].grants.push('data.posts')
  const setStored = value => pool.query("UPDATE site_settings SET value=$1 WHERE key='pluginPackages'", [value])
  try {
    await setStored(JSON.stringify(tampered))
    assert.match(active(), /^quarantined\text\.site-digest\t/m)
  } finally {
    await setStored(saved)
  }
  await submit({action:'disable', id})
  await request(detail, 404, auth)
  await submit(remove)
  assert.equal((await pool.query("SELECT key FROM site_settings WHERE key LIKE 'pluginEvents.%' OR key='pluginPackages'")).rowCount, 0)
}

export async function testExtensionsBrowser({editor, site, form, post, fits}) {
  await editor.goto(path)
  await form('preview').locator('input[type=file]').setInputFiles(example.path)
  await post('preview', 200)
  const install = form('install')
  const boxes = install.locator('input[type=checkbox]')
  assert.equal(await boxes.count(), 7)
  assert.equal(await install.locator('input:checked').count(), 0)
  for (const name of Object.keys(all)) await install.locator('[name=' + name + ']').check()
  await post('install')
  const row = editor.locator('article[data-package-id="' + id + '"]')
  await row.locator('a[data-admin-page]').click()
  await editor.waitForURL('**' + detail)
  assert.equal(await editor.locator('#admin-sidebar a[aria-current=page]').getAttribute('href'), path)
  assert.equal(await row.locator('[data-component]').count(), 4)
  await fits(editor)
  await site.goto('/')
  const extension = site.locator('[data-extension="' + id + '"]')
  assert.equal(await extension.locator('[data-component=card]').count(), 1)
  await fits(site)
  await editor.goto(path)
  await row.locator('details[data-permissions] summary').click()
  const change = form('permissions')
  assert.equal(await change.locator('input:checked').count(), 7)
  await change.locator('[name=grant_admin]').uncheck()
  await change.locator('[name=grant_components]').uncheck()
  await fits(editor)
  await post('permissions')
  await row.locator('details[data-events] summary').click()
  assert.equal(await row.locator('a[data-admin-page]').count(), 0)
  await fits(editor)
  await site.reload()
  assert.equal(await extension.locator('[data-component]').count(), 0)
  assert.ok((await extension.textContent()).trim())
  await row.locator('details[data-uninstall] summary').click()
  await form('uninstall').locator('input[name=confirm]').check()
  await post('uninstall')
  assert.equal(await row.count(), 0)

  // A module that ignores a missing grant is isolated on its first render.
  // The admin can repair its grants through the native form, without JS.
  const failing = bundle({
    permissions:['ui.components'],
    wasm:constant({components:[{type:'notice', tone:'info', text:'已恢复展示'}]}),
  })
  await form('preview').locator('input[type=file]').setInputFiles({
    name:'requires-grant.zip', mimeType:'application/zip', buffer:failing,
  })
  await post('preview', 200)
  await post('install')
  await site.reload()
  assert.equal(await extension.count(), 0)
  await editor.goto(path)
  assert.equal(await row.getAttribute('data-state'), 'quarantined')
  assert.ok(await row.locator('[data-fault]').isVisible())
  await fits(editor)
  await row.locator('details[data-permissions] summary').click()
  await form('permissions').locator('[name=grant_components]').check()
  await post('permissions')
  assert.equal(await row.getAttribute('data-state'), 'enabled')
  await site.reload()
  assert.ok((await extension.textContent()).includes('已恢复展示'))
  await row.locator('details[data-uninstall] summary').click()
  await form('uninstall').locator('input[name=confirm]').check()
  await post('uninstall')
  assert.equal(await row.count(), 0)
}
