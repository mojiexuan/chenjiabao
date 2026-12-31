// These flows use only the isolated Postgres databases created by run.mjs.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { signPlugin, publicHex } from '../scripts/sign-plugin.mjs'
import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { noteModule } from '../examples/plugins/build.mjs'
import { pluginZip } from '../examples/plugins/zip.mjs'
import { session, formSession } from './session.mjs'
import { testExtensions, testExtensionsBrowser } from './extensions.mjs'
import { testPluginRuntime } from './plugin-runtime.mjs'
import { sample, unpack, variant } from './plugin-zip.mjs'
import { testQuarantine } from './quarantine.mjs'
import { testNativeDependency, testWorkers } from './workers.mjs'

const path = '/admin/plugins/packages'
const preview = path + '/preview'
const article = '/posts/center-post'
const original = sample('reading-note-v1')
const replacement = sample('reading-note-v2')
const first = original.bytes
const second = replacement.bytes
const { id } = original.manifest
const legacy = Buffer.from(JSON.stringify({...original.manifest, wasm:original.wasm.toString('base64')}))
const emptyWasm = Buffer.from('AGFzbQEAAAA=', 'base64')
const marker = 'data-extension="' + id + '"'
const tip = '读到这里，哪一句最值得记下来？'
const updated = '合上这一页之前，试着用自己的话，给今天读到的内容起一个新标题。'
const pack = (patch, deflate) => variant(original, patch, deflate)
const digest = data => createHash('sha256').update(data).digest('hex')

const settings = async pool => {
  const { rows } = await pool.query(
    "SELECT key, value::json FROM site_settings WHERE key IN ('pluginCenter','pluginPackages')",
  )
  return Object.fromEntries(rows.map(({key, value}) => [key, value]))
}

async function waitForReplica(replica) {
  const deadline = Date.now() + 12000
  do {
    const r = await fetch(replica + article, { signal:AbortSignal.timeout(3000) })
    assert.equal(r.status, 200)
    const html = await r.text()
    if (html.includes(updated)) {
      assert.ok(!html.includes(tip))
      return
    }
    assert.ok(html.includes(tip), '升级过程中旧版应继续提供内容')
    await sleep(250)
  } while (Date.now() < deadline)
  assert.fail('第二个实例未同步新版插件')
}

export async function testPackages(base, pool, request, restart, withReplica, getHost) {
  assert.equal((await pool.query('SELECT current_database() AS name')).rows[0].name, 'plugin_suite')
  await restart({})
  const owner = await session(pool)
  const reader = await session(pool, 'user')
  const admin = await formSession(base, owner)
  const visitor = await formSession(base, reader)
  const initial = await settings(pool)
  let revision = initial.pluginCenter.revision

  const upload = (bytes, status = 200, user = admin, csrf = user.csrf, filename = 'note.zip') => {
    const form = new FormData()
    form.append('_csrf', csrf)
    form.append('package', new Blob([bytes], {type:'application/zip'}), filename)
    return request(preview, status, { method:'POST', headers:user.headers, body:form })
  }

  // Confirm exactly the original ZIP bytes, including compression and metadata.
  const inspect = async (bytes, action, checked = []) => {
    const {manifest, wasm} = unpack(bytes)
    const html = await upload(bytes)
    assert.ok(html.includes('data-action="' + action + '"'))
    const fields = html.match(/<input\b[^>]*name="grant_[^>]*>/g) || []
    assert.equal(fields.length, manifest.permissions?.length || 0)
    assert.deepEqual(fields.filter(tag => tag.includes(' checked')).map(tag => tag.match(/name="([^"]+)"/)[1]).sort(), checked)
    const hidden = name => {
      const input = html.match(/<input\b[^>]*>/g).find(tag => tag.includes('name="' + name + '"'))
      assert.ok(input, '确认页缺少字段 ' + name)
      return input.match(/\bvalue="([^"]*)"/)[1]
    }
    assert.equal(hidden('revision'), String(revision))
    assert.equal(hidden('bundle'), bytes.toString('base64'))
    assert.equal(hidden('digest'), digest(bytes))
    assert.ok(!html.replace(hidden('bundle'), '').includes(wasm.toString('base64')))
    return { action, id:manifest.id, digest:hidden('digest'), bundle:hidden('bundle') }
  }
  const submit = async (params, status = 303, user = admin, target = path) => {
    await request(target, status, {
      method:'POST', headers:user.headers,
      body:new URLSearchParams({ _csrf:user.csrf, revision, id, ...params }),
    })
    const {pluginCenter} = await settings(pool)
    if (status === 303) {
      revision++
      const latest = pluginCenter.history[0]
      assert.equal(latest.id, params.id || id)
      assert.equal(latest.action, params.action)
      assert.equal(latest.actor, 701)
    }
    assert.equal(pluginCenter.revision, revision)
  }

  try {
    await request('/api/admin/plugins/monitor', 401)
    await request('/api/admin/plugins/monitor', 403, {headers:visitor.headers})
    await request('/admin/plugins/monitor', 403, {headers:visitor.headers})
    await request(path, 303)
    await request(path, 403, {headers:visitor.headers})
    await upload(first, 403, visitor)
    await upload(first, 403, admin, '')
    await upload(first, 403, admin, visitor.csrf)
    await upload(Buffer.alloc(96 * 1024 + 1, 32), 400)
    await upload(first, 400, admin, admin.csrf, 'note.json')
    await upload(first, 200, admin, admin.csrf, 'note.ZIP')
    await upload(legacy, 400)
    await upload(pluginZip(JSON.parse(legacy), original.wasm), 400)
    await upload(first.subarray(0, -1), 400)
    await upload(pack({wasm:Buffer.alloc(65537)}, true), 400)
    await upload(pack({name:'x'.repeat(8193)}, true), 400)
    // Flip only a UTF-8 continuation byte. The resulting text and Wasm are
    // still valid, so the checksum is what must reject this archive.
    const corrupt = Buffer.from(first)
    const textAt = corrupt.indexOf(tip)
    assert.ok(textAt > 0)
    corrupt[textAt + 2] ^= 1
    await upload(corrupt, 400)
    const duplicate = new FormData()
    duplicate.append('_csrf', admin.csrf)
    for (const bytes of [first, second]) duplicate.append('package', new Blob([bytes]), 'note.zip')
    await request(preview, 400, {method:'POST', headers:admin.headers, body:duplicate})
    const query = '/fragments/search?q=' + encodeURIComponent('插件包')
    assert.ok((await request(query, 200, {headers:admin.headers})).includes(path))
    assert.ok(!(await request(query, 200, {headers:visitor.headers})).includes(path))
    for (const fields of [
      {id:'comments'}, {id:'ext.invalid/path'}, {api:99}, {version:'next'}, {slot:'unknown'},
      {requires:['ext.unknown']}, {requires:[id]}, {wasm:Buffer.from('not wasm')}, {wasm:emptyWasm},
      {wasm:Buffer.alloc(64 * 1024 + 1)},
    ]) await upload(pack(fields), 400)

    const install = await inspect(first, 'install')
    assert.deepEqual(await settings(pool), initial)
    assert.ok(!(await request(article)).includes(marker))
    await submit(install, 403, visitor)
    await submit({...install, _csrf:''}, 403)
    await submit({...install, id:'ext.some-other'}, 400)
    await submit({...install, grant_admin:'1'}, 400)
    await submit({...install, digest:'0'.repeat(64)}, 400)
    await submit({...install, bundle:second.toString('base64')}, 400)
    for (const invalid of [pack({wasm:emptyWasm}), legacy, corrupt]) {
      await submit({...install, bundle:invalid.toString('base64'), digest:digest(invalid)}, 400)
    }
    await submit(install)
    assert.equal((await settings(pool)).pluginPackages[id].bundle, first.toString('base64'))
    await submit({action:'permissions', grant_site:'1'}, 400)
    await submit({...install, revision:revision - 1}, 409)
    await upload(first, 400)
    const installed = await request(article)
    assert.ok(installed.includes(tip) && installed.includes(marker))
    assert.ok(installed.indexOf(marker) > installed.indexOf('id="post-content"'))
    assert.ok(!(await request('/')).includes(marker))
    assert.ok(!(await request('/api' + article)).html.includes(tip))
    for (const route of ['/api/settings','/api/admin/settings']) {
      const data = await request(route, 200, {headers:admin.headers})
      assert.ok(!('pluginPackages' in data) && !('pluginCenter' in data))
    }

    // A native or guest dependency must stay available for an active dependent.
    const child = 'ext.page-tip'
    const untrusted = '引用 <b>"&'
    const dependent = pack({
      id:child, name:untrusted, slot:'home.after-hero', requires:[id,'comments'],
      wasm:noteModule(untrusted),
    }, true)
    await submit(await inspect(dependent, 'install'))
    for (const html of [await request('/'), await request(path, 200, {headers:admin.headers})]) {
      assert.ok(html.includes('引用 &lt;b&gt;&quot;&amp;'))
      assert.ok(!html.includes(untrusted))
    }
    await submit({action:'disable'}, 400)
    await submit({action:'disable', id:'comments'}, 400, admin, '/admin/plugins')
    await testNativeDependency({getHost, request, admin, submit, child})
    await upload(pack({version:'2.0.0', requires:[child]}), 400)
    await submit({action:'disable', id:child})
    assert.ok(!(await request('/')).includes('data-extension="' + child + '"'))
    await submit({action:'uninstall', confirm:'1'}, 400)
    await submit({action:'uninstall', confirm:'1', id:child})
    await submit({action:'restart'})
    const listActive = await restart({CMS_THEME:'jade'})
    assert.match(listActive(), /^enabled\text\.reading-note\t1\.0\.0\tapi=1\twasm\t/m)
    assert.ok((await request(article)).includes(tip))

    // Force a database rejection after staging the new module. Both keys and
    // the active renderers must survive intact, and the same review can retry.
    const upgrade = await inspect(second, 'upgrade')
    const before = await settings(pool)
    await pool.query("ALTER TABLE site_settings ADD CONSTRAINT reject_upgrade CHECK (key <> 'pluginCenter') NOT VALID")
    try {
      await submit(upgrade, 500)
      assert.deepEqual(await settings(pool), before)
      assert.ok((await request(article)).includes(tip))
    } finally {
      await pool.query('ALTER TABLE site_settings DROP CONSTRAINT reject_upgrade')
    }

    await withReplica(async replica => {
      assert.ok((await (await fetch(replica + article)).text()).includes(tip))
      await submit(upgrade)
      const html = await request(article)
      assert.ok(html.includes(updated) && !html.includes(tip))
      await waitForReplica(replica)
    })
    await upload(first, 400)
    const rollback = {action:'rollback', confirm:'1'}
    assert.ok((await request(path,200,{headers:admin.headers})).includes('data-rollback'))
    await submit({action:'rollback'},400)
    await submit({...rollback,grant_admin:'1'},400)
    await submit(rollback)
    assert.ok((await request(article)).includes(tip))
    await submit(rollback,400)
    await submit(await inspect(second,'upgrade'))
    await upload(pack({version:'3.0.0', wasm:emptyWasm}), 400)
    assert.ok((await request(article)).includes(updated))
    await submit({action:'disable'})
    await upload(dependent, 400)
    const next = pack({version:'3.0.0', slot:'article.before-content'})
    await submit(await inspect(next, 'upgrade'))
    const listDisabled = await restart({})
    assert.match(listDisabled(), /^disabled\text\.reading-note\t3\.0\.0\t/m)
    assert.ok(!(await request(article)).includes(marker))
    await submit({action:'enable'})
    const enabled = await request(article)
    assert.ok(enabled.includes(tip) && enabled.includes(marker) && enabled.indexOf(marker) < enabled.indexOf('id="post-content"'))
    await submit({action:'uninstall'}, 400)
    await submit({action:'uninstall', confirm:'1'})
    assert.ok(!(await request(article)).includes(marker))
    assert.ok(!('pluginPackages' in await settings(pool)))
    const listRemoved = await restart({})
    assert.ok(!listRemoved().includes(id))
    assert.ok(!(await request(article)).includes(marker))

    // This module forwards its entire input by returning (ptr << 32) | len.
    // Even a request with an admin cookie must only expose public page data.
    const echo = pack({
      id:'ext.echo', slot:'article.after-article',
      wasm:Buffer.from('AGFzbQEAAAABBwFgAn9/AX4DAgEABQQBAQEBBxMCBm1lbW9yeQIABnJlbmRlcgAACg4BDAAgAK1CIIYgAa2ECw==', 'base64'),
    })
    await submit(await inspect(echo, 'install'))
    for (const [url, title] of [[article, '插件设置'], ['/posts/center-a', '推荐一']]) {
      const html = await request(url, 200, {headers:admin.headers})
      const text = html.split('data-extension="ext.echo"')[1]?.match(/\{[^<]+\}/)?.[0]
      assert.ok(text)
      assert.deepEqual(JSON.parse(text.replaceAll('&quot;', '"')), {title, path:url})
    }
    await submit({action:'uninstall', confirm:'1', id:'ext.echo'})
    await testExtensions({pool, request, restart, withReplica, admin, visitor, owner, upload, inspect, submit})
    await testPluginRuntime({pool, request, restart, admin, upload, inspect, submit, withReplica})
    await testQuarantine({pool, request, restart, withReplica, admin, owner, inspect, submit, settings, legacy})
    const {privateKey} = generateKeyPairSync('ed25519')
    const signed = signPlugin(first,privateKey)
    const signedUpgrade = signPlugin(second,privateKey)
    const strict = {CMS_REQUIRE_SIGNED_PLUGINS:'true',CMS_PLUGIN_PUBLIC_KEYS:publicHex(privateKey)}
    await upload(signed,400)
    await restart(strict)
    await upload(first,400)
    const pristine = {...install,revision}
    await submit(pristine,400)
    const altered = Buffer.from(signed)
    altered[10]^=1
    await upload(altered,400)
    assert.match(await upload(signed),/签名已验证/)
    await submit(await inspect(signed,'install'))
    await submit(await inspect(signedUpgrade,'upgrade'))
    await restart(strict)
    await submit(rollback)
    assert.ok((await request(article)).includes(tip))
    await submit({action:'uninstall',confirm:'1'})
    await restart({})
    await testWorkers({pool, getHost, request, admin, inspect, submit, restart, recovered:async () => {
      const {pluginCenter} = await settings(pool)
      assert.equal(pluginCenter.revision, ++revision)
      assert.equal(pluginCenter.history[0].actor, 0)
    }})
  } finally {
    await reader.remove()
    await owner.remove()
  }
}

export async function testPackagesBrowser(browser, base, pool) {
  const owner = await session(pool)
  const mobile = await browser.newContext({
    baseURL:base, viewport:{ width:390, height:844 }, javaScriptEnabled:false,
  })
  const desktop = await browser.newContext({baseURL:base, viewport:{ width:1440, height:900 }})
  try {
    const editor = await mobile.newPage()
    const site = await desktop.newPage()
    for (const tab of [editor, site]) {
      tab.setDefaultTimeout(10000)
      await tab.context().addCookies([{name:'mjx_session', value:owner.token, url:base, httpOnly:true, sameSite:'Lax'}])
    }
    const fits = async tab => assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const card = editor.locator('article[data-package-id="' + id + '"]')
    const form = action => editor.locator('form[data-action="' + action + '"]')
    const post = async (action, status = 303) => {
      const url = base + (action === 'preview' ? preview : path)
      const [response] = await Promise.all([
        editor.waitForResponse(r => r.url() === url && r.request().method() === 'POST'),
        form(action).locator('button[type=submit]').click(),
      ])
      assert.equal(response.status(), status)
      await fits(editor)
    }
    const publish = async (major, action) => {
      const input = form('preview').locator('input[type=file]')
      assert.ok((await input.getAttribute('accept')).includes('.zip'))
      await input.setInputFiles(major === 1 ? original.path : replacement.path)
      await post('preview', 200)
      assert.equal(await card.getAttribute('data-version'), major + '.0.0')
      assert.ok((await editor.locator('main').innerText()).includes(digest(major === 1 ? first : second)))
      await post(action)
      await editor.locator('#plugin-history li:first-child[data-id="' + id + '"][data-event="' + action + '"]').waitFor()
      assert.equal(await card.getAttribute('data-state'), 'enabled')
      assert.equal(await card.getAttribute('data-version'), major + '.0.0')
    }
    await site.goto('/admin')
    await site.keyboard.press('Control+k')
    await site.locator('#command input').fill('插件包')
    await site.locator('#cmdk-list [href="' + path + '"]').click()
    await site.waitForURL('**' + path)
    await fits(site)
    await editor.goto('/admin/plugins')
    await editor.locator('main').getByRole('link',{name:'安装第三方插件',exact:true}).click()
    await editor.waitForURL('**' + path)
    assert.ok(await editor.getByText('还没有安装第三方插件',{exact:true}).isVisible())
    await publish(1, 'install')
    await site.goto('/posts/browser-article')
    const extension = site.locator('[' + marker + ']')
    assert.equal((await extension.textContent()).trim(), tip)
    await publish(2, 'upgrade')
    await site.reload()
    assert.equal((await extension.textContent()).trim(), updated)
    for(const tab of [editor,site]) {
      await tab.goto('/admin/plugins')
      await tab.locator('main a[href="/admin/plugins/monitor"]').click()
      const processRow = tab.locator('[data-plugin-id="'+id+'"][data-health="healthy"]')
      assert.match(await processRow.innerText(),/常驻内存/)
      assert.match(await processRow.innerText(),/响应耗时/)
      await fits(tab)
    }
    await editor.goto(path)
    await card.locator('details[data-rollback] summary').click()
    await form('rollback').locator('input[name=confirm]').check()
    await post('rollback')
    await editor.locator('#plugin-history li:first-child[data-event="rollback"]').waitFor()
    assert.equal(await card.getAttribute('data-version'), '1.0.0')
    await site.goto('/posts/browser-article')
    assert.equal((await extension.textContent()).trim(), tip)
    await site.emulateMedia({colorScheme:'dark'})
    await site.goto(path)
    await fits(site)
    assert.ok(await site.locator('html').evaluate(el => el.classList.contains('dark')))
    await card.locator('details[data-uninstall] summary').click()
    await form('uninstall').locator('input[name=confirm]').check()
    await post('uninstall')
    await form('preview').waitFor()
    assert.equal(await card.count(), 0)
    await site.goto('/posts/browser-article')
    assert.equal(await extension.count(), 0)
    await testExtensionsBrowser({editor, site, form, post, fits})
  } finally {
    await mobile.close()
    await desktop.close()
    await owner.remove()
  }
}
