// Exercise an actual guest trap and malformed startup records in plugin_suite only.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { noteModule } from '../examples/plugins/build.mjs'
import { sample, variant } from './plugin-zip.mjs'

const path = '/admin/plugins/packages'
const source = sample('reading-note-v1')
const good = source.manifest.id
const guest = 'ext.trap'
const child = 'ext.follow'
const safe = '/posts/center-a'
const failing = '/posts/center-post'
const has = (html, id) => html.includes('data-extension="' + id + '"')

// Same ABI as reading-note. Before returning "ready-visitor", this fixture executes
// unreachable if input[12] == 0x92, the last UTF-8 byte of 插 in {"title":"插件设置"...}.
// The synthetic probe and the other article succeed.
const trap = Buffer.from('AGFzbQEAAAABBwFgAn9/AX4DAgEABQQBAQEBBxMCBm1lbW9yeQIABnJlbmRlcgAAChMBEQAgAC0ADEGSAUYEQAALQg0LCxMBAEEACw1yZWFkeS12aXNpdG9y', 'base64')
const record = bytes => ({
  enabled:true, bundle:bytes.toString('base64'), digest:createHash('sha256').update(bytes).digest('hex'),
})

function row(html, id, state) {
  const body = html.split('data-package-id="' + id + '"')[1]?.split('</article>')[0]
  assert.ok(body?.includes('data-state="' + state + '"'), id + ' should be ' + state)
  if (state === 'quarantined') assert.ok(body.includes('data-fault'))
  return body
}

async function testPrivateCallbacks({request, admin, owner, inspect, submit, panel, remove}) {
  const digest = sample('site-digest')
  const id = digest.manifest.id
  // A component is accepted in the synthetic probe but cannot be rendered
  // on the real page without a grant. Even the admin path uses the same guard.
  const backend = variant(digest, {
    slot:'none', permissions:['admin.page','ui.components'],
    wasm:noteModule(JSON.stringify({components:[{type:'metric', label:'访问量', value:'1'}]})),
  })
  await submit({...await inspect(backend, 'install'), grant_admin:'1'})
  const page = path + '/' + id
  await request(page, 400, {headers:admin.headers})
  await request(page, 404, {headers:admin.headers})
  assert.ok(!row(await panel(), id, 'quarantined').includes('data-admin-page'))
  await submit({action:'permissions', id, grant_admin:'1', grant_components:'1'})
  assert.ok((await request(page, 200, {headers:admin.headers})).includes('data-component="metric"'))
  await remove(id)

  // The first listener traps on approved:true (input[len-6] == 't').
  // The probe has approved:false, so it returns a valid text receipt.
  const listener = 'ext.failing-listener'
  const wasm = Buffer.from('AGFzbQEAAAABBwFgAn9/AX4DAgEABQQBAQEBBxMCBm1lbW9yeQIABnJlbmRlcgAAChkBFwAgACABakEGay0AAEH0AEYEQAALQg0LCxMBAEEACw17InRleHQiOiJvayJ9', 'base64')
  const fields = {slot:'none', permissions:['events.comments']}
  for (const patch of [{...fields, id:listener, wasm}, fields]) {
    await submit({...await inspect(variant(digest, patch), 'install'), grant_event_comments:'1'})
  }
  for (const n of [1,2]) {
    await request('/api/comments', 200, {
      method:'POST', headers:{authorization:'Bearer ' + owner.token, 'content-type':'application/json'},
      body:JSON.stringify({postId:701, content:'事件隔离 ' + n}),
    })
    const deadline = Date.now() + 5000
    let list
    do {
      await sleep(50)
      list = await panel()
    } while (list.split('收到新评论').length <= n && Date.now() < deadline)
    assert.equal(row(list, id, 'enabled').split('收到新评论').length, n + 1)
    assert.ok(row(list, listener, 'quarantined').split('data-topic=').length <= 2)
  }
  await remove(listener)
  await remove(id)
}

async function testStorageFailure({pool, request, admin, restart, panel}) {
  const read = async key => (await pool.query('SELECT value FROM site_settings WHERE key=$1', [key])).rows[0].value
  const write = (key, value) => pool.query('UPDATE site_settings SET value=$2 WHERE key=$1', [key, value])
  const bundles = await read('pluginPackages')
  const center = await read('pluginCenter')
  const config = JSON.parse(center)
  const rejected = async (route, id, revision, action) => request(route, 400, {
    method:'POST', headers:admin.headers,
    body:new URLSearchParams({_csrf:admin.csrf, revision, id, action}),
  })
  const restricted = async () => {
    await request('/readyz')
    assert.ok(!has(await request(safe), good))
    const disabled = await panel()
    assert.ok(disabled.includes('data-storage-error') && !disabled.includes('data-action="preview"'))
  }
  try {
    // Whole-registry corruption must preserve the unreadable bytes.
    await write('pluginPackages', '{')
    await restart({})
    await restricted()
    await rejected(path, good, config.revision, 'disable')
    assert.equal(await read('pluginPackages'), '{')
    assert.equal(await read('pluginCenter'), center)
    await write('pluginPackages', bundles)

    // A malformed center cannot authorize any optional module or writer.
    await write('pluginCenter', '{')
    await restart({})
    await restricted()
    await request('/api/gallery', 404)
    await request('/admin/plugins', 200, {headers:admin.headers})
    await rejected('/admin/plugins', 'comments', 0, 'enable')
    await rejected(path, good, 0, 'disable')
    assert.equal(await read('pluginCenter'), '{')
    assert.equal(await read('pluginPackages'), bundles)

    // A single invalid option isolates only the corresponding built-in.
    config.values['article.related'] = '999'
    const invalidOption = JSON.stringify(config)
    await write('pluginCenter', invalidOption)
    const list = await restart({})
    assert.match(list(), /^disabled\tarticle\.related\t/m)
    await request('/api/gallery')
    assert.ok(has(await request(safe), good))
    assert.equal(await read('pluginCenter'), invalidOption)
  } finally {
    await write('pluginPackages', bundles)
    await write('pluginCenter', center)
    await restart({})
  }
}

export async function testQuarantine({pool, request, restart, withReplica, admin, owner, inspect, submit, settings, legacy}) {
  assert.equal((await pool.query('SELECT current_database() AS name')).rows[0].name, 'plugin_suite')
  const panel = () => request(path, 200, {headers:admin.headers})
  const remove = id => submit({id, action:'uninstall', confirm:'1'})
  const fault = async () => (await pool.query('SELECT 1 FROM site_settings WHERE key=$1', ['pluginFault.' + guest])).rowCount
  const stored = value => pool.query("UPDATE site_settings SET value=$1 WHERE key='pluginPackages'", [value])
  const dependent = variant(source, {id:child, requires:[guest], slot:'home.after-hero'})
  const broken = variant(source, {id:guest, wasm:trap})
  await submit(await inspect(source.bytes, 'install'))
  await submit(await inspect(broken, 'install'))
  await submit(await inspect(dependent, 'install'))

  const warm = async () => {
    const html = await request(safe)
    assert.ok(has(html, guest) && has(html, good))
    assert.ok(has(await request('/'), child))
  }
  const isolated = async () => {
    const html = await request(safe)
    assert.ok(!has(html, guest) && has(html, good))
    assert.ok(!has(await request('/'), child))
    const list = await panel()
    row(list, guest, 'quarantined')
    row(list, child, 'quarantined')
    row(list, good, 'enabled')
    await request('/readyz')
  }
  const before = await settings(pool)
  await withReplica(async base => {
    const replica = async path => {
      const res = await fetch(base + path, {signal:AbortSignal.timeout(3000)})
      assert.equal(res.status, 200)
      return res.text()
    }
    await warm()
    assert.ok(has(await replica(safe), guest))
    assert.ok(has(await replica('/'), child))
    const failed = await request(failing)
    assert.ok(!has(failed, guest) && has(failed, good))
    // Both instances had cached output. Only the first saw the failing page.
    await isolated()
    const deadline = Date.now() + 12000
    let html
    do {
      await sleep(200)
      html = await replica(safe)
    } while (has(html, guest) && Date.now() < deadline)
    assert.ok(!has(html, guest) && has(html, good))
    assert.ok(!has(await replica('/'), child))
  })
  assert.deepEqual((await settings(pool)).pluginCenter, before.pluginCenter)
  assert.equal(await fault(), 1)
  for (const url of ['/api/settings', '/api/admin/settings']) {
    const keys = Object.keys(await request(url, 200, {headers:admin.headers}))
    assert.ok(!keys.some(key => key.startsWith('pluginFault.')))
  }
  const active = await restart({})
  assert.match(active(), /^quarantined\text\.trap\t/m)
  await isolated()
  await submit({id:guest, action:'restart'})
  await warm()
  await request(failing)
  await isolated()
  await submit(await inspect(variant(source, {id:guest, version:'2.0.0'}), 'upgrade'))
  await warm()
  assert.ok(has(await request(failing), guest))
  assert.equal(await fault(), 0)
  await remove(child)
  await remove(guest)

  // A legacy DB package is still loadable. One bad digest, malformed record
  // or invalid binary must not take the healthy plugin or application offline.
  const invalid = variant(source, {id:guest, wasm:Buffer.from('not a module')})
  const packages = {
    [good]:record(legacy),
    [guest]:record(invalid),
    [child]:record(dependent),
    'ext.digest':{...record(variant(source, {id:'ext.digest'})), digest:'0'.repeat(64)},
    'ext.damaged':{enabled:true, bundle:123},
    'ext.orphan':record(variant(source, {id:'ext.orphan', requires:['ext.unknown']})),
    'ext.left':record(variant(source, {id:'ext.left', requires:['ext.right']})),
    'ext.right':record(variant(source, {id:'ext.right', requires:['ext.left']})),
  }
  await stored(JSON.stringify(packages))
  const loaded = await restart({})
  await isolated()
  const list = await panel()
  const cli = loaded().split(/\r?\n/)
  const invalidIds = [guest, 'ext.digest', 'ext.damaged', 'ext.orphan', 'ext.left', 'ext.right']
  for (const id of invalidIds) {
    const item = row(list, id, 'quarantined')
    assert.ok(item.includes('data-broken') && item.includes('data-action="uninstall"'))
    assert.ok(!item.includes('data-action="restart"'))
    assert.ok(cli.some(line => line.startsWith('quarantined\t' + id + '\t')), id)
  }
  assert.ok(cli.some(line => line.startsWith('enabled\t' + good + '\t')))
  await submit({action:'restart', id:'ext.damaged'}, 400)
  await submit({action:'restart', id:good})
  assert.deepEqual((await settings(pool)).pluginPackages['ext.damaged'], packages['ext.damaged'])
  await remove(child)
  for (const id of invalidIds) await remove(id)
  await submit(await inspect(sample('reading-note-v2').bytes, 'upgrade'))
  assert.ok((await request(safe)).includes('合上这一页之前'))

  await testStorageFailure({pool, request, admin, restart, panel})
  await remove(good)
  await testPrivateCallbacks({request, admin, owner, inspect, submit, panel, remove})
  assert.equal((await pool.query("SELECT key FROM site_settings WHERE key LIKE 'pluginFault.%' OR key='pluginPackages'")).rowCount, 0)
}
