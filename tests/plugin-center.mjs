// Runs after the 16 startup combinations in the isolated plugin_suite database.
// Test actual HTML, API and routing changes without restarting the app.
import assert from 'node:assert/strict'
import { Agent, get } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { session, formSession } from './session.mjs'
import { modules, checkModules } from './plugins.mjs'
import { testBusinessWorkers } from './workers.mjs'

const path = '/admin/plugins'
const optional = [...modules, 'article.copy-code', 'article.related']
const fixed = ['cache', 'search.postgres', 'content', 'site', 'account', 'admin', 'syndication']
const article = '/posts/center-post'
const stored = async pool => {
  const { rows } = await pool.query("SELECT value::json AS config FROM site_settings WHERE key='pluginCenter'")
  return rows[0]?.config
}

function checkCards(page, disabled) {
  const tags = [...page.matchAll(/<article\b[^>]*\bdata-plugin-id="([^"]+)"[^>]*>/g)]
  assert.equal(tags.length, fixed.length + optional.length)
  for (const id of [...fixed, ...optional]) {
    const tag = tags.find(m => m[1] === id)?.[0]
    assert.ok(tag?.includes('data-state="' + (disabled.includes(id) ? 'disabled' : 'enabled') + '"'), id)
  }
  assert.doesNotMatch(page, /data-site-theme=|\/assets\/theme-/)
}

// Force both reads through the exact same TCP connection. A make-service-only
// swap would leave the original routes mounted on an existing connection.
async function checkKeepAlive(base, change) {
  const agent = new Agent({ keepAlive:true, maxSockets:1 })
  const read = () => new Promise((resolve, reject) => {
    const req = get(base + '/gallery', { agent, signal:AbortSignal.timeout(10000) }, res => {
      res.resume()
      res.on('end', () => resolve([res.statusCode, req.reusedSocket]))
      res.on('error', reject)
    })
    req.on('error', reject)
  })
  try {
    assert.deepEqual(await read(), [200, false])
    await change('gallery', 'disable')
    assert.deepEqual(await read(), [404, true])
    await change('gallery', 'enable')
    assert.deepEqual(await read(), [200, true])
  } finally {
    agent.destroy()
  }
}

export async function testPluginCenter(base, pool, request, restart, withReplica, getHost) {
  assert.equal((await pool.query('SELECT current_database() AS name')).rows[0].name, 'plugin_suite')
  await pool.query(`
    INSERT INTO users(email,name,role,created_at) VALUES ('reader@example.invalid','读者','user','2000-01-01');
    INSERT INTO posts(slug,title,content,status,published_at) VALUES
      ('center-post','插件设置',E'~~~\nhello\n~~~','published',now()),
      ('center-a','推荐一','文章一','published',now()),
      ('center-b','推荐二','文章二','published',now());
  `)
  const owner = await session(pool)
  const reader = await session(pool, 'user')
  const visitor = await formSession(base, reader)
  const member = await formSession(base, owner)
  const admin = (url, status = 200, method = 'GET', body) => request(url, status, {
    method, headers:{ authorization:'Bearer ' + owner.token, 'content-type':'application/json' },
    body:JSON.stringify(body),
  })
  const initial = await request(path, 200, { headers:member.headers })
  checkCards(initial, [])
  let revision = Number(initial.match(/name="revision" value="(\d+)"/)?.[1])
  assert.equal(revision, 0)
  const send = async (params, user = member, url = base) => {
    const r = await fetch(url + path, {
      headers:user.headers, redirect:'manual', method:'POST', signal:AbortSignal.timeout(10000),
      body:new URLSearchParams({ _csrf:user.csrf, revision, ...params }),
    })
    await r.text()
    if (r.status === 303) assert.equal(new URL(r.headers.get('location'), url).pathname, path)
    return r.status
  }
  const change = async (id, action, value) => {
    const args = value === undefined ? { id, action } : { id, action, value }
    assert.equal(await send(args), 303, id + ' ' + action)
    revision++
  }
  const before = await stored(pool)
  const disable = { id:'comments', action:'disable' }
  await request(path, 303)
  await request(path, 403, { headers:visitor.headers })
  assert.equal(await send(disable, visitor), 403)
  assert.equal(await send({ ...disable, _csrf:'' }), 403)
  assert.equal(await send({ ...disable, _csrf:visitor.csrf }), 403)
  const query = '/fragments/search?q=' + encodeURIComponent('插件')
  assert.ok((await admin(query)).includes('href="' + path + '"'))
  assert.ok(!(await request(query, 200, { headers:visitor.headers })).includes(path))
  for (const id of [...fixed, '../comments']) assert.equal(await send({ ...disable, id }), 400, id)
  for (const params of [
    { ...disable, action:'unknown' }, { ...disable, action:'enable' }, { ...disable, revision:'invalid' },
    { id:'comments', action:'configure', value:'字'.repeat(25) },
    { id:'gallery', action:'configure', value:'  ' },
    { id:'toolbox', action:'configure', value:'标题\n换行' },
    { id:'article.related', action:'configure', value:'4' },
  ]) assert.equal(await send(params), 400, JSON.stringify(params))
  assert.deepEqual(await stored(pool), before)

  await checkKeepAlive(base, change)
  // Reject the write after candidate assembly. Live routes and durable state
  // must both remain on the previous revision, and a later change must work.
  const healthy = await stored(pool)
  await pool.query("ALTER TABLE site_settings ADD CONSTRAINT reject_plugin_write CHECK (key <> 'pluginCenter') NOT VALID")
  try {
    assert.equal(await send({ id:'links', action:'disable' }), 500)
    await request('/links')
    assert.deepEqual(await stored(pool), healthy)
  } finally {
    await pool.query('ALTER TABLE site_settings DROP CONSTRAINT reject_plugin_write')
  }
  // Exercise the per-process writer and the database lock shared by instances.
  const operation = { id:'comments', action:'restart' }
  const race = async url => {
    const results = await Promise.all([send(operation), send(operation, member, url)])
    assert.deepEqual(results.sort(), [303, 409])
    revision++
    const log = (await stored(pool)).history[0]
    assert.equal(log.action, 'restart')
    assert.equal(log.actor, 701)
    assert.equal(log.revision, revision)
  }
  await race(base)
  await withReplica(async replica => {
    await race(replica)
    const route = async () => {
      const res = await fetch(replica + '/links', { signal:AbortSignal.timeout(3000) })
      await res.text()
      return res.status
    }
    assert.equal(await route(), 200)
    await change('links', 'disable')
    const deadline = Date.now() + 10000
    while (await route() === 200 && Date.now() < deadline) await sleep(150)
    assert.equal(await route(), 404)
    checkCards(await admin(path), ['links'])
    await change('links', 'enable')
    assert.equal(await send({ ...disable, revision:revision - 1 }, member, replica), 409)
  })

  const raw = await request('/api' + article)
  assert.equal(raw.related.length, 3)
  assert.match(await request(article), /class="code-copy"/)
  const enabled = active => Object.fromEntries(modules.map(id => [id, active]))
  await checkModules(request, admin, enabled(true))
  for (const id of optional) await change(id, 'disable')
  checkCards(await admin(path), optional)
  assert.equal(await send(disable), 400)
  assert.equal(await send(operation), 400)
  assert.doesNotMatch(await request(article), /class="code-copy"|接着读|id="comments"/)
  await checkModules(request, admin, enabled(false))
  await restart({ CMS_THEME:'jade' })
  checkCards(await admin(path), optional)
  assert.doesNotMatch(await request(article), /data-plugin=/)
  await request('/api/gallery', 404)
  for (const id of optional) await change(id, 'enable')
  await checkModules(request, admin, enabled(true))
  const countCards = html => html.split('data-plugin="article.related"')[1].split('</section>')[0].match(/<article /g).length
  assert.equal(countCards(await request(article)), 3)

  const custom = '测试<b>"&'
  const escaped = '测试&lt;b&gt;&quot;&amp;'
  const pages = { comments:article, links:'/links', toolbox:'/about', gallery:'/gallery', 'article.copy-code':article }
  for (const [id, url] of Object.entries(pages)) {
    await change(id, 'configure', ' ' + id + custom + ' ')
    const html = await request(url)
    assert.ok(html.includes(id + escaped), id)
    assert.ok(!html.includes(custom), id)
  }
  await change('article.related', 'configure', '1')
  assert.equal(countCards(await request(article)), 1)
  assert.ok((await request(article)).includes('aria-label="article.copy-code' + escaped + '"'))
  const saved = await stored(pool)
  assert.equal(saved.values.comments, 'comments' + custom)
  assert.ok(!(await admin(path)).includes(custom))
  for (const settings of [await request('/api/settings'), await admin('/api/admin/settings')]) {
    assert.ok(!Object.hasOwn(settings, 'pluginCenter'))
  }
  await change('comments', 'disable')
  const listActive = await restart({ CMS_DISABLED_PLUGINS:'gallery', CMS_THEME:'jade' })
  const list = listActive()
  assert.match(list, /^disabled\tcomments\t/m)
  assert.match(list, /^disabled\tgallery\t/m)
  assert.match(list, /^enabled\tlinks\t/m)
  assert.doesNotMatch(list, /测试|插件设置/)
  checkCards(await admin(path), ['gallery', 'comments'])
  assert.equal(await send({ id:'gallery', action:'enable' }), 400)
  await request('/gallery', 404)
  await change('comments', 'enable')
  assert.ok((await request(article)).includes('comments' + escaped))
  await restart({ CMS_THEME:'jade' })
  checkCards(await admin(path), [])
  assert.ok((await request('/gallery')).includes('gallery' + escaped))
  assert.equal(countCards(await request(article)), 1)
  // The process-wide rate limiter must outlive router rebuilds.
  const search = '/api/search?q=SuiteProbe'
  for (let i = 0; i < 40; i++) await request(search)
  await request(search, 429)
  for (const id of optional) await change(id, 'reset')
  await request(search, 429)
  for (const url of new Set(Object.values(pages))) assert.ok(!(await request(url)).includes(escaped))
  assert.equal(countCards(await request(article)), 3)
  const restored = await request('/api' + article)
  assert.equal(restored.html, raw.html)
  assert.deepEqual(restored.related.map(p => p.slug), raw.related.map(p => p.slug))
  // Use a fresh process after exhausting the previous host's search budget.
  await restart({})
  await testBusinessWorkers({base, getHost, pool, request, admin, change})
  const final = await stored(pool)
  assert.deepEqual(final.values, {})
  assert.deepEqual(final.disabled, [])
  assert.equal(final.revision, revision)
  assert.deepEqual(final.history.map(event => event.revision), Array.from({ length:Math.min(30, revision) }, (_, i) => revision - i))
  await reader.remove()
  await owner.remove()
}

export async function testPluginCenterBrowser(browser, base, pool) {
  const owner = await session(pool)
  const cookie = { name:'mjx_session', value:owner.token, url:base, httpOnly:true, sameSite:'Lax' }
  const plain = await browser.newContext({ baseURL:base, viewport:{ width:390, height:844 }, javaScriptEnabled:false })
  const live = await browser.newContext({ baseURL:base, viewport:{ width:1440, height:900 }, colorScheme:'light' })
  const errors = []
  try {
    const editor = await plain.newPage()
    const page = await live.newPage()
    for (const tab of [editor, page]) {
      tab.setDefaultTimeout(10000)
      tab.on('pageerror', e => errors.push(e.message))
      await tab.context().addCookies([cookie])
    }
    const fits = async tab => assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.goto('/admin')
    await page.keyboard.press('Control+k')
    await page.locator('#command input').fill('插件')
    await page.locator('#cmdk-list [href="/admin/plugins"]').click()
    await page.waitForURL('**' + path)
    await fits(page)
    assert.equal(await page.locator('#plugin-comments [data-requires] a[href="#plugin-site"]').count(), 1)
    assert.equal(await page.locator('#plugin-site [data-dependents] a[href="#plugin-comments"]').count(), 1)
    assert.equal(await page.locator('[aria-label="系统插件"] form').count(), 0)

    await editor.goto(path)
    const row = editor.locator('#plugin-comments')
    const submit = async (action, value) => {
      const form = row.locator('form[data-action="' + action + '"]')
      if (!(await form.isVisible())) await row.locator('summary').click()
      if (value) await form.locator('input[name=value]').fill(value)
      await fits(editor)
      const [response] = await Promise.all([
        editor.waitForResponse(r => r.url() === base + path && r.request().method() === 'POST'),
        form.locator('button[type=submit]').click(),
      ])
      assert.equal(response.status(), 303)
      await editor.locator('#plugin-history li:first-child[data-id="comments"][data-event="' + action + '"]').waitFor()
      assert.equal(await row.getAttribute('data-state'), action === 'disable' ? 'disabled' : 'enabled')
    }
    const post = '/posts/browser-article'
    const heading = page.locator('#comments h2')
    await submit('configure', '读者回响')
    await page.goto(post)
    assert.match(await heading.textContent(), /读者回响/)
    await submit('disable')
    await page.reload()
    assert.equal(await page.locator('#comments').count(), 0)
    await submit('enable')
    await page.reload()
    assert.match(await heading.textContent(), /读者回响/)
    await submit('restart')
    await submit('reset')
    await page.reload()
    assert.match(await heading.textContent(), /评论/)
    await page.setViewportSize({ width:390, height:844 })
    await page.emulateMedia({ colorScheme:'dark' })
    await page.goto(path)
    await page.locator('#plugin-comments summary').click()
    await fits(page)
    assert.ok(await page.locator('html').evaluate(root => root.classList.contains('dark')))
    assert.equal(await page.locator('#plugin-history li').count(), 5)
    assert.deepEqual(errors, [])
  } finally {
    await live.close()
    await plain.close()
    await owner.remove()
  }
}
